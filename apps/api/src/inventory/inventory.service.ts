import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, StockMovementType } from '@prisma/client';
import type { StockAdjustmentRequest, StockRow } from '@wholesaleos/contracts';
import { AuditService } from '../audit/audit.service';
import { RequestContext } from '../common/context';
import { dec } from '../common/decimal';
import { BusinessRuleException } from '../common/errors';
import { IdempotencyService } from '../common/idempotency';
import { PrismaService, Tx } from '../prisma/prisma.service';

type Dec = Prisma.Decimal;
interface LockedBalance { id: string; physical_qty: Dec; reserved_qty: Dec }

/** Sign convention for manual operations: quantity is entered positive and the operation sets direction. */
const DIRECTION: Record<StockAdjustmentRequest['operation'], 1 | -1 | 0> = {
  OPENING: 1, STOCK_ADD: 1, DAMAGE: -1, LOSS: -1, ADJUSTMENT: 0,
};

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly idempotency: IdempotencyService,
  ) {}

  async defaultWarehouseId(tx: Tx, tenantId: string, warehouseId?: string) {
    const w = await tx.warehouse.findFirst({ where: warehouseId ? { tenantId, id: warehouseId } : { tenantId, isDefault: true } });
    if (!w) throw new NotFoundException('Warehouse not found');
    return w.id;
  }

  /** Converts a quantity in any unit the product is sold in into base units. */
  async toBaseQty(tx: Tx, tenantId: string, productId: string, unitId: string, qty: Dec) {
    const pu = await tx.productUnit.findFirst({ where: { tenantId, productId, unitId } });
    if (!pu) throw new NotFoundException({ code: 'UNIT_NOT_SOLD', message: 'Product does not use this unit' });
    return qty.mul(pu.conversionFactor);
  }

  /**
   * Locks the (warehouse, product) balance row, creating it if missing. All stock
   * changes go through here so concurrent requests serialise per product (LLD §8).
   */
  async lockBalance(tx: Tx, tenantId: string, warehouseId: string, productId: string): Promise<LockedBalance> {
    await tx.$executeRaw`
      INSERT INTO stock_balances (id, tenant_id, warehouse_id, product_id, physical_qty, reserved_qty, updated_at)
      VALUES (gen_random_uuid(), ${tenantId}::uuid, ${warehouseId}::uuid, ${productId}::uuid, 0, 0, now())
      ON CONFLICT (warehouse_id, product_id) DO NOTHING`;
    const rows = await tx.$queryRaw<LockedBalance[]>`
      SELECT id, physical_qty, reserved_qty FROM stock_balances
      WHERE warehouse_id = ${warehouseId}::uuid AND product_id = ${productId}::uuid AND tenant_id = ${tenantId}::uuid
      FOR UPDATE`;
    return { ...rows[0], physical_qty: dec(rows[0].physical_qty), reserved_qty: dec(rows[0].reserved_qty) };
  }

  /** Records one ledger movement and updates the balance. Caller owns the transaction. */
  async applyMovement(tx: Tx, ctx: RequestContext, m: {
    warehouseId: string; productId: string; type: StockMovementType; baseQty: Dec; enteredQty: Dec; enteredUnitId: string;
    reason?: string; referenceType?: string; referenceId?: string;
  }) {
    const bal = await this.lockBalance(tx, ctx.tenantId, m.warehouseId, m.productId);
    const physicalAfter = bal.physical_qty.add(m.baseQty);
    if (physicalAfter.isNegative()) {
      throw new BusinessRuleException('INSUFFICIENT_STOCK', 'Not enough physical stock', { physical: bal.physical_qty.toFixed(4), requested: m.baseQty.abs().toFixed(4) });
    }
    if (physicalAfter.lessThan(bal.reserved_qty)) {
      throw new BusinessRuleException('STOCK_RESERVED', 'This would remove stock already reserved for orders', {
        physical: bal.physical_qty.toFixed(4), reserved: bal.reserved_qty.toFixed(4),
      });
    }
    await tx.stockBalance.update({ where: { id: bal.id }, data: { physicalQty: physicalAfter } });
    return tx.stockMovement.create({
      data: {
        tenantId: ctx.tenantId, warehouseId: m.warehouseId, productId: m.productId, type: m.type,
        quantity: m.baseQty, enteredQty: m.enteredQty, enteredUnitId: m.enteredUnitId, balanceAfter: physicalAfter,
        reason: m.reason, referenceType: m.referenceType, referenceId: m.referenceId, userId: ctx.userId,
      },
    });
  }

  /** Manual stock operation from either owner app (POST /inventory/adjustments). */
  adjust(ctx: RequestContext, input: StockAdjustmentRequest, idempotencyKey?: string) {
    return this.idempotency.run(ctx.tenantId, 'inventory.adjust', idempotencyKey, input, async (tx) => {
      const warehouseId = await this.defaultWarehouseId(tx, ctx.tenantId, input.warehouseId);
      const entered = dec(input.quantity);
      const dir = DIRECTION[input.operation];
      if (dir !== 0 && entered.isNegative()) throw new BadRequestException({ code: 'NEGATIVE_QUANTITY', message: `Quantity must be positive for ${input.operation}` });
      if (input.operation === 'ADJUSTMENT' && !input.reason) throw new BadRequestException({ code: 'REASON_REQUIRED', message: 'A reason is required for stock adjustments' });
      if (input.operation === 'OPENING') {
        const prior = await tx.stockMovement.count({ where: { tenantId: ctx.tenantId, warehouseId, productId: input.productId } });
        if (prior > 0) throw new BusinessRuleException('OPENING_ALREADY_SET', 'Opening stock can only be entered before any other movement; use an adjustment');
      }
      const signedEntered = dir === 0 ? entered : entered.mul(dir);
      const baseQty = await this.toBaseQty(tx, ctx.tenantId, input.productId, input.unitId, signedEntered);
      const movement = await this.applyMovement(tx, ctx, {
        warehouseId, productId: input.productId, type: input.operation, baseQty, enteredQty: signedEntered,
        enteredUnitId: input.unitId, reason: input.reason,
      });
      await this.audit.record(tx, ctx, { action: 'stock.adjusted', entityType: 'stock_movement', entityId: movement.id, after: {
        operation: input.operation, productId: input.productId, warehouseId, baseQty: baseQty.toFixed(4), balanceAfter: movement.balanceAfter.toFixed(4), reason: input.reason,
      } });
      return this.movementView(movement);
    });
  }

  /**
   * Reserves stock for a reference (e.g. a confirmed order). Locks rows in product-id
   * order so two orders touching the same products cannot deadlock.
   */
  async reserve(tx: Tx, ctx: RequestContext, warehouseId: string, items: { productId: string; baseQty: Dec }[], ref: { type: string; id: string }) {
    const merged = new Map<string, Dec>();
    for (const i of items) merged.set(i.productId, (merged.get(i.productId) ?? dec(0)).add(i.baseQty));
    const shortages: { productId: string; available: string; requested: string }[] = [];
    for (const productId of [...merged.keys()].sort()) {
      const qty = merged.get(productId)!;
      const bal = await this.lockBalance(tx, ctx.tenantId, warehouseId, productId);
      const available = bal.physical_qty.sub(bal.reserved_qty);
      if (available.lessThan(qty)) { shortages.push({ productId, available: available.toFixed(4), requested: qty.toFixed(4) }); continue; }
      await tx.stockBalance.update({ where: { id: bal.id }, data: { reservedQty: bal.reserved_qty.add(qty) } });
      await tx.stockReservation.create({ data: { tenantId: ctx.tenantId, warehouseId, productId, quantity: qty, referenceType: ref.type, referenceId: ref.id } });
    }
    // Throwing rolls back the whole transaction, so a partial reservation never persists
    if (shortages.length) throw new BusinessRuleException('INSUFFICIENT_STOCK', 'Not enough available stock', { shortages });
  }

  /** Releases all active reservations for a reference (e.g. order cancelled). */
  async release(tx: Tx, ctx: RequestContext, ref: { type: string; id: string }) {
    const active = await tx.stockReservation.findMany({
      where: { tenantId: ctx.tenantId, referenceType: ref.type, referenceId: ref.id, status: 'ACTIVE' },
      orderBy: { productId: 'asc' },
    });
    for (const r of active) {
      const bal = await this.lockBalance(tx, ctx.tenantId, r.warehouseId, r.productId);
      await tx.stockBalance.update({ where: { id: bal.id }, data: { reservedQty: bal.reserved_qty.sub(r.quantity) } });
      await tx.stockReservation.update({ where: { id: r.id }, data: { status: 'RELEASED' } });
    }
    return active.length;
  }

  async listStock(tenantId: string, q: { page: number; pageSize: number; search?: string; warehouseId?: string; lowStockOnly: boolean }) {
    const warehouseId = await this.defaultWarehouseId(this.prisma, tenantId, q.warehouseId);
    const search = q.search ? `%${q.search}%` : null;
    const filters = Prisma.sql`
      FROM products p
      JOIN units u ON u.id = p.base_unit_id
      LEFT JOIN stock_balances b ON b.product_id = p.id AND b.warehouse_id = ${warehouseId}::uuid
      WHERE p.tenant_id = ${tenantId}::uuid AND p.is_active
        ${search ? Prisma.sql`AND (p.name ILIKE ${search} OR p.sku ILIKE ${search})` : Prisma.empty}
        ${q.lowStockOnly ? Prisma.sql`AND p.low_stock_threshold IS NOT NULL AND COALESCE(b.physical_qty,0) - COALESCE(b.reserved_qty,0) <= p.low_stock_threshold` : Prisma.empty}`;
    const [rows, [{ count }]] = await Promise.all([
      this.prisma.$queryRaw<{ id: string; sku: string; name: string; unit: string; physical: Dec | null; reserved: Dec | null; threshold: Dec | null }[]>`
        SELECT p.id, p.sku, p.name, u.code AS unit, b.physical_qty AS physical, b.reserved_qty AS reserved, p.low_stock_threshold AS threshold
        ${filters} ORDER BY p.name LIMIT ${q.pageSize} OFFSET ${(q.page - 1) * q.pageSize}`,
      this.prisma.$queryRaw<{ count: bigint }[]>`SELECT count(*) ${filters}`,
    ]);
    const items: StockRow[] = rows.map((r) => {
      const physical = dec(r.physical ?? 0), reserved = dec(r.reserved ?? 0), available = physical.sub(reserved);
      return {
        productId: r.id, sku: r.sku, productName: r.name, warehouseId, baseUnit: r.unit,
        physicalQty: physical.toFixed(4), reservedQty: reserved.toFixed(4), availableQty: available.toFixed(4),
        lowStockThreshold: r.threshold ? dec(r.threshold).toFixed(4) : null,
        isLowStock: r.threshold != null && available.lessThanOrEqualTo(dec(r.threshold)),
      };
    });
    return { items, page: q.page, pageSize: q.pageSize, total: Number(count) };
  }

  async listMovements(tenantId: string, q: { page: number; pageSize: number; warehouseId?: string; productId?: string; type?: StockMovementType }) {
    const where: Prisma.StockMovementWhereInput = { tenantId, warehouseId: q.warehouseId, productId: q.productId, type: q.type };
    const [items, total] = await Promise.all([
      this.prisma.stockMovement.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.stockMovement.count({ where }),
    ]);
    return { items: items.map((m) => this.movementView(m)), page: q.page, pageSize: q.pageSize, total };
  }

  private movementView(m: Prisma.StockMovementGetPayload<object>) {
    return {
      id: m.id, warehouseId: m.warehouseId, productId: m.productId, type: m.type,
      quantity: m.quantity.toFixed(4), enteredQty: m.enteredQty.toFixed(4), enteredUnitId: m.enteredUnitId,
      balanceAfter: m.balanceAfter.toFixed(4), reason: m.reason, referenceType: m.referenceType, referenceId: m.referenceId,
      userId: m.userId, createdAt: m.createdAt,
    };
  }
}
