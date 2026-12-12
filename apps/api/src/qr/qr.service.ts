import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, QrStatus } from '@prisma/client';
import type { BindQrRequest, QrBatchView, QrView, StickerReconciliationRow } from '@wholesaleos/contracts';
import { z } from 'zod';
import { formatStickerCode, parseStickerCode, qrListQuery, stickerSerial, stickerToken } from '@wholesaleos/contracts';
import { randomBytes } from 'crypto';
import { AuditService } from '../audit/audit.service';
import { RequestContext } from '../common/context';
import { dec } from '../common/decimal';
import { BusinessRuleException } from '../common/errors';
import { IdempotencyService } from '../common/idempotency';
import { InventoryService } from '../inventory/inventory.service';
import { PrismaService, Tx } from '../prisma/prisma.service';

type Dec = Prisma.Decimal;
const f = (v: Dec) => v.toFixed(4);

type QrRow = Prisma.QrCodeGetPayload<object>;

@Injectable()
export class QrService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly inventory: InventoryService,
    private readonly idempotency: IdempotencyService,
  ) {}

  // ───────────── batches ─────────────

  /**
   * Registers N blank codes with consecutive serials and a random token each (WQ-000124-K7M3QX).
   * Serials never repeat, even across failed or reprinted runs; the token stops guessed codes from scanning.
   */
  async createBatch(ctx: RequestContext, count: number): Promise<{ batch: QrBatchView; codes: string[] }> {
    return this.prisma.$transaction(async (tx) => {
      // Same gap-free counter trick as document numbers: the upsert locks the row until commit
      const [{ start }] = await tx.$queryRaw<{ start: number }[]>`
        INSERT INTO document_sequences (tenant_id, key, next) VALUES (${ctx.tenantId}::uuid, 'QRCODE', ${count + 1})
        ON CONFLICT (tenant_id, key) DO UPDATE SET next = document_sequences.next + ${count}
        RETURNING next - ${count} AS start`;
      const [{ n }] = await tx.$queryRaw<{ n: number }[]>`
        INSERT INTO document_sequences (tenant_id, key, next) VALUES (${ctx.tenantId}::uuid, 'QRBATCH', 2)
        ON CONFLICT (tenant_id, key) DO UPDATE SET next = document_sequences.next + 1
        RETURNING next - 1 AS n`;
      const first = Number(start);
      const codes = Array.from({ length: count }, (_, i) => formatStickerCode(first + i, stickerToken((n) => randomBytes(n))));
      const batch = await tx.qrBatch.create({
        data: { tenantId: ctx.tenantId, number: Number(n), count, firstCode: codes[0], lastCode: codes[count - 1], createdBy: ctx.userId },
      });
      await tx.qrCode.createMany({ data: codes.map((code) => ({ tenantId: ctx.tenantId, code, batchId: batch.id })) });
      await this.audit.record(tx, ctx, { action: 'qr.batch_created', entityType: 'qr_batch', entityId: batch.id, after: { count, first: codes[0], last: codes[count - 1] } });
      return { batch: await this.batchView(tx, batch), codes };
    }, { timeout: 30000 });
  }

  private async batchView(db: Tx | PrismaService, b: Prisma.QrBatchGetPayload<object>): Promise<QrBatchView> {
    const u = await db.user.findUnique({ where: { id: b.createdBy }, select: { name: true } });
    return { id: b.id, number: b.number, count: b.count, firstCode: b.firstCode, lastCode: b.lastCode, createdAt: b.createdAt.toISOString(), createdByName: u?.name ?? null };
  }

  async listBatches(ctx: RequestContext) {
    const rows = await this.prisma.qrBatch.findMany({ where: { tenantId: ctx.tenantId }, orderBy: { number: 'desc' }, take: 50 });
    return Promise.all(rows.map((b) => this.batchView(this.prisma, b)));
  }

  async batchCodes(ctx: RequestContext, batchId: string) {
    const b = await this.prisma.qrBatch.findFirst({ where: { id: batchId, tenantId: ctx.tenantId } });
    if (!b) throw new NotFoundException('Batch not found');
    const codes = await this.prisma.qrCode.findMany({ where: { tenantId: ctx.tenantId, batchId }, select: { code: true, status: true } });
    // Codes grow past six digits; numeric order keeps a reprinted sheet in the original sequence.
    codes.sort((a, b) => stickerSerial(a.code) - stickerSerial(b.code));
    return { batch: await this.batchView(this.prisma, b), codes };
  }

  // ───────────── lookup ─────────────

  async view(db: Tx | PrismaService, tenantId: string, q: QrRow): Promise<QrView> {
    const [product, binder] = await Promise.all([
      q.productId ? db.product.findUnique({ where: { id: q.productId }, include: { units: true } }) : null,
      q.boundBy ? db.user.findUnique({ where: { id: q.boundBy }, select: { name: true } }) : null,
    ]);
    const baseUnit = product ? await db.unit.findUnique({ where: { id: product.baseUnitId }, select: { code: true } }) : null;
    const defaultPack = product?.units.find((u) => !u.isBase && u.isDefaultPack);
    // Largest-unit fallback preserves the previous receiving default for older or incomplete product setups.
    const usual = product
      ? defaultPack?.conversionFactor ?? product.units.reduce((m, u) => (u.conversionFactor.greaterThan(m) ? u.conversionFactor : m), dec(1))
      : null;
    return {
      id: q.id, code: q.code, status: q.status, productId: q.productId, sku: product?.sku ?? null, productName: product?.name ?? null,
      baseUnit: baseUnit?.code ?? null, usualBoxQty: usual ? f(usual) : null,
      initialQty: f(q.initialQty), remainingQty: f(q.remainingQty), boundAt: q.boundAt?.toISOString() ?? null, boundByName: binder?.name ?? null,
      bindMode: q.bindMode, voidReason: q.voidReason, replacedBy: q.replacedBy,
    };
  }

  private async findOrThrow(db: Tx | PrismaService, tenantId: string, rawCode: string) {
    const code = parseStickerCode(rawCode);
    const q = await db.qrCode.findUnique({ where: { tenantId_code: { tenantId, code } } });
    if (!q) throw new NotFoundException({ code: 'UNKNOWN_QR', message: 'This sticker is not registered. Use stickers printed from the QR sheets page.' });
    return q;
  }

  /** Row lock so two phones scanning the same box cannot both take from it. */
  async lockCode(tx: Tx, tenantId: string, rawCode: string): Promise<QrRow | null> {
    const code = parseStickerCode(rawCode);
    await tx.$queryRaw`SELECT id FROM qr_codes WHERE tenant_id = ${tenantId}::uuid AND code = ${code} FOR UPDATE`;
    return tx.qrCode.findUnique({ where: { tenantId_code: { tenantId, code } } });
  }

  async get(ctx: RequestContext, code: string, orderId?: string, itemId?: string): Promise<QrView> {
    const q = await this.findOrThrow(this.prisma, ctx.tenantId, code);
    const v = await this.view(this.prisma, ctx.tenantId, q);
    if (orderId && itemId) {
      const selected = await this.prisma.orderItem.findFirst({ where: { id: itemId, tenantId: ctx.tenantId, orderId } });
      if (!selected) throw new NotFoundException('Order item not found');
      if (q.productId === selected.productId && selected.pickedBase.lessThan(selected.baseQuantity)) {
        const needed = selected.baseQuantity.sub(selected.pickedBase);
        v.forOrder = { itemId: selected.id, needed: f(needed), suggested: f(Prisma.Decimal.min(needed, q.remainingQty)) };
      } else v.forOrder = null;
    } else if (orderId && q.productId) {
      const open = (await this.prisma.orderItem.findMany({ where: { tenantId: ctx.tenantId, orderId, productId: q.productId }, orderBy: { lineNo: 'asc' } }))
        .find((l) => l.pickedBase.lessThan(l.baseQuantity));
      if (open) {
        const needed = open.baseQuantity.sub(open.pickedBase);
        v.forOrder = { itemId: open.id, needed: f(needed), suggested: f(Prisma.Decimal.min(needed, q.remainingQty)) };
      } else v.forOrder = null;
    }
    return v;
  }

  async list(ctx: RequestContext, q: z.infer<typeof qrListQuery>) {
    const where: Prisma.QrCodeWhereInput = {
      tenantId: ctx.tenantId, productId: q.productId, status: q.status, batchId: q.batchId,
      ...(q.search ? { OR: [{ code: { contains: q.search, mode: 'insensitive' } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.qrCode.findMany({ where, orderBy: { code: 'asc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.qrCode.count({ where }),
    ]);
    return { items: await Promise.all(rows.map((r) => this.view(this.prisma, ctx.tenantId, r))), page: q.page, pageSize: q.pageSize, total };
  }

  // ───────────── stock breakdown ─────────────

  /**
   * Where a product's stock physically is: in stickered boxes, taken for open orders, or still unlabelled.
   * physical = stickered + inOpenOrders + unstickered, so labelling existing stock can never exceed what exists.
   * Caller should hold the balance lock when the answer decides a write.
   */
  async breakdown(tx: Tx | PrismaService, tenantId: string, warehouseId: string, productId: string) {
    const [bal, stickered, picking] = await Promise.all([
      tx.stockBalance.findFirst({ where: { warehouseId, productId, tenantId }, select: { physicalQty: true } }),
      tx.qrCode.aggregate({ where: { tenantId, productId, status: 'ACTIVE' }, _sum: { remainingQty: true } }),
      tx.orderItemPick.aggregate({ where: { tenantId, releasedAt: null, consumedAt: null, orderItem: { productId } }, _sum: { quantity: true } }),
    ]);
    const physical = dec(bal?.physicalQty ?? 0);
    const st = dec(stickered._sum.remainingQty ?? 0);
    const pk = dec(picking._sum.quantity ?? 0);
    return { physical, stickered: st, inOpenOrders: pk, unstickered: physical.sub(st).sub(pk) };
  }

  async reconciliation(ctx: RequestContext, search?: string, onlyUnstickered = false): Promise<StickerReconciliationRow[]> {
    const warehouseId = await this.inventory.defaultWarehouseId(this.prisma, ctx.tenantId);
    const products = await this.prisma.product.findMany({
      where: { tenantId: ctx.tenantId, isActive: true, ...(search ? { OR: [{ name: { contains: search, mode: 'insensitive' } }, { sku: { contains: search, mode: 'insensitive' } }] } : {}) },
      orderBy: { name: 'asc' }, take: 500,
    });
    const units = new Map((await this.prisma.unit.findMany({ where: { id: { in: products.map((p) => p.baseUnitId) } }, select: { id: true, code: true } })).map((u) => [u.id, u.code]));
    const rows: StickerReconciliationRow[] = [];
    for (const p of products) {
      const b = await this.breakdown(this.prisma, ctx.tenantId, warehouseId, p.id);
      if (b.physical.isZero() && b.stickered.isZero() && b.inOpenOrders.isZero()) continue;
      if (onlyUnstickered && !b.unstickered.greaterThan(0)) continue;
      rows.push({ productId: p.id, sku: p.sku, productName: p.name, baseUnit: units.get(p.baseUnitId) ?? '', physical: f(b.physical), stickered: f(b.stickered), inOpenOrders: f(b.inOpenOrders), unstickered: f(b.unstickered) });
    }
    return rows;
  }

  // ───────────── bind (receive or tag) ─────────────

  bind(ctx: RequestContext, code: string, input: BindQrRequest, idempotencyKey?: string) {
    return this.idempotency.run(ctx.tenantId, 'qr.bind', idempotencyKey, { code, ...input }, async (tx) => {
      if (input.mode === 'TAG_EXISTING' && !ctx.permissions.has('inventory.adjust')) {
        throw new ForbiddenException({ code: 'PERMISSION_DENIED', message: 'Only the owner or a manager can label stock that is already counted' });
      }
      const q = await this.lockCode(tx, ctx.tenantId, code);
      if (!q) throw new NotFoundException({ code: 'UNKNOWN_QR', message: 'This sticker is not registered. Use stickers printed from the QR sheets page.' });
      if (q.status !== 'BLANK') {
        const v = await this.view(tx, ctx.tenantId, q);
        throw new BusinessRuleException('QR_ALREADY_USED', q.status === 'VOID' ? 'This sticker was voided' : `This sticker is already on ${v.productName ?? 'a box'}`, {
          status: q.status, productName: v.productName, remainingQty: v.remainingQty,
        });
      }
      const product = await tx.product.findFirst({ where: { tenantId: ctx.tenantId, id: input.productId } });
      if (!product) throw new NotFoundException('Product not found');
      if (!product.isActive) throw new BusinessRuleException('PRODUCT_INACTIVE', `${product.name} is inactive`);
      const qty = dec(input.quantity);
      const warehouseId = await this.inventory.defaultWarehouseId(tx, ctx.tenantId);

      if (input.mode === 'RECEIVE') {
        await this.inventory.applyMovement(tx, ctx, {
          warehouseId, productId: product.id, type: 'STOCK_ADD', baseQty: qty, enteredQty: qty, enteredUnitId: product.baseUnitId,
          reason: `Sticker ${code}`, referenceType: 'qr_code', referenceId: q.id,
        });
      } else {
        // Hold the balance lock so two people tagging at once cannot label the same stock twice
        await this.inventory.lockBalance(tx, ctx.tenantId, warehouseId, product.id);
        const b = await this.breakdown(tx, ctx.tenantId, warehouseId, product.id);
        if (qty.greaterThan(b.unstickered)) {
          throw new BusinessRuleException('TAG_EXCEEDS_STOCK', `Only ${b.unstickered.toFixed(0)} of ${product.name} are in stock without a sticker`, { unstickered: f(b.unstickered), requested: f(qty) });
        }
      }
      const updated = await tx.qrCode.update({
        where: { id: q.id },
        data: { status: 'ACTIVE', productId: product.id, initialQty: qty, remainingQty: qty, boundAt: new Date(), boundBy: ctx.userId, bindMode: input.mode },
      });
      await this.audit.record(tx, ctx, { action: 'qr.bound', entityType: 'qr_code', entityId: q.id, after: { code, productId: product.id, quantity: f(qty), mode: input.mode } });
      return this.view(tx, ctx.tenantId, updated);
    });
  }

  // ───────────── void / adjust ─────────────

  async void(ctx: RequestContext, code: string, input: { reason: string; replaceWithCode?: string }): Promise<QrView> {
    return this.prisma.$transaction(async (tx) => {
      const q = await this.lockCode(tx, ctx.tenantId, code);
      if (!q) throw new NotFoundException({ code: 'UNKNOWN_QR', message: 'Sticker not found' });
      if (q.status === 'VOID') throw new BusinessRuleException('QR_ALREADY_VOID', 'This sticker is already voided');
      // Replacing keeps the stock; voiding alone leaves the stock unlabelled, which needs adjust rights
      if (!input.replaceWithCode && q.status !== 'BLANK' && !ctx.permissions.has('inventory.adjust')) {
        throw new ForbiddenException({ code: 'PERMISSION_DENIED', message: 'Scan a fresh sticker to replace this one' });
      }
      let replacedBy: string | null = null;
      if (input.replaceWithCode) {
        if (q.status === 'BLANK') throw new BusinessRuleException('NOTHING_TO_REPLACE', 'A blank sticker has nothing to move; just discard it');
        const n = await this.lockCode(tx, ctx.tenantId, input.replaceWithCode);
        if (!n) throw new NotFoundException({ code: 'UNKNOWN_QR', message: 'The replacement sticker is not registered' });
        if (n.status !== 'BLANK') throw new BusinessRuleException('REPLACEMENT_NOT_BLANK', 'The replacement sticker is already in use');
        await tx.qrCode.update({
          where: { id: n.id },
          data: { status: q.status === 'EMPTY' ? 'EMPTY' : 'ACTIVE', productId: q.productId, initialQty: q.initialQty, remainingQty: q.remainingQty, boundAt: new Date(), boundBy: ctx.userId, bindMode: 'REPLACEMENT' },
        });
        // Boxes already counted on open orders follow the new sticker
        await tx.orderItemPick.updateMany({ where: { tenantId: ctx.tenantId, qrCodeId: q.id }, data: { qrCodeId: n.id } });
        replacedBy = n.code;
      }
      const updated = await tx.qrCode.update({
        where: { id: q.id },
        data: { status: 'VOID', voidedAt: new Date(), voidReason: input.reason, replacedBy, ...(replacedBy ? { remainingQty: 0 } : {}) },
      });
      await this.audit.record(tx, ctx, { action: 'qr.voided', entityType: 'qr_code', entityId: q.id, before: { status: q.status, remaining: f(q.remainingQty) }, after: { reason: input.reason, replacedBy } });
      return this.view(tx, ctx.tenantId, updated);
    });
  }

  /** After a physical count: set what is really left in the box. The ledger gets an ADJUSTMENT for the difference. */
  async adjust(ctx: RequestContext, code: string, quantity: string, reason: string): Promise<QrView> {
    return this.prisma.$transaction(async (tx) => {
      const q = await this.lockCode(tx, ctx.tenantId, code);
      if (!q) throw new NotFoundException({ code: 'UNKNOWN_QR', message: 'Sticker not found' });
      if (q.status !== 'ACTIVE' && q.status !== 'EMPTY') throw new BusinessRuleException('QR_NOT_ADJUSTABLE', 'Only a sticker linked to a product can be corrected');
      const target = dec(quantity);
      const delta = target.sub(q.remainingQty);
      if (!delta.isZero()) {
        const product = await tx.product.findUniqueOrThrow({ where: { id: q.productId! } });
        const warehouseId = await this.inventory.defaultWarehouseId(tx, ctx.tenantId);
        await this.inventory.applyMovement(tx, ctx, {
          warehouseId, productId: product.id, type: 'ADJUSTMENT', baseQty: delta, enteredQty: delta, enteredUnitId: product.baseUnitId,
          reason: `Sticker ${code}: ${reason}`, referenceType: 'qr_code', referenceId: q.id,
        });
      }
      const updated = await tx.qrCode.update({ where: { id: q.id }, data: { remainingQty: target, status: target.isZero() ? 'EMPTY' : 'ACTIVE' as QrStatus } });
      await this.audit.record(tx, ctx, { action: 'qr.adjusted', entityType: 'qr_code', entityId: q.id, before: { remaining: f(q.remainingQty) }, after: { remaining: f(target), reason } });
      return this.view(tx, ctx.tenantId, updated);
    });
  }

  // ───────────── order picks (called by OrdersService inside its transaction) ─────────────

  /** Puts `qty` (base units) back on stickers: used when a scan is undone or an order is cancelled. */
  async restorePicks(tx: Tx, picks: { id: string; qrCodeId: string | null; quantity: Dec }[], amounts?: Map<string, Dec>) {
    for (const p of picks) {
      const back = amounts?.get(p.id) ?? p.quantity;
      if (p.qrCodeId) {
        const q = await tx.qrCode.findUniqueOrThrow({ where: { id: p.qrCodeId } });
        // A voided box keeps whatever was moved off it; restoring onto it would hide stock
        if (q.status !== 'VOID') {
          await tx.qrCode.update({ where: { id: q.id }, data: { remainingQty: q.remainingQty.add(back), status: 'ACTIVE' } });
        }
      }
      if (back.greaterThanOrEqualTo(p.quantity)) await tx.orderItemPick.update({ where: { id: p.id }, data: { releasedAt: new Date() } });
      else await tx.orderItemPick.update({ where: { id: p.id }, data: { quantity: p.quantity.sub(back) } });
    }
  }
}
