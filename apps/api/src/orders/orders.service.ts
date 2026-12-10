import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { CreateOrderRequest, Invoice, OrderEventName, OrderSummary, OrderView, ScanItemRequest } from '@wholesaleos/contracts';
import { orderListQuery } from '@wholesaleos/contracts';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import { nextDocumentNumber } from '../accounting/sequence';
import { AuditService } from '../audit/audit.service';
import { InvoicesService } from '../billing/invoices.service';
import { RequestContext } from '../common/context';
import { today } from '../common/dates';
import { dec } from '../common/decimal';
import { BusinessRuleException } from '../common/errors';
import { IdempotencyService } from '../common/idempotency';
import { InventoryService } from '../inventory/inventory.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PricingService } from '../pricing/pricing.service';
import { PrismaService, Tx } from '../prisma/prisma.service';

const include = { items: { orderBy: { lineNo: 'asc' } }, events: { orderBy: { createdAt: 'asc' } } } satisfies Prisma.OrderInclude;
type Full = Prisma.OrderGetPayload<{ include: typeof include }>;
type Dec = Prisma.Decimal;
const f = (v: Dec) => v.toFixed(4);

const isLineDone = (i: { pickedQuantity: Dec; quantity: Dec; isShort: boolean }) => i.pickedQuantity.greaterThanOrEqualTo(i.quantity) || i.isShort;
const lineTotal = (i: { quantity: Dec; unitPrice: Dec; discountPercent: Dec }) => {
  const gross = i.quantity.mul(i.unitPrice);
  return gross.sub(gross.mul(i.discountPercent).div(100)).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
};

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly pricing: PricingService,
    private readonly inventory: InventoryService,
    private readonly invoices: InvoicesService,
    private readonly idempotency: IdempotencyService,
    private readonly notifications: NotificationsService,
  ) {}

  // ───────────── views ─────────────

  private async view(tx: Tx, tenantId: string, o: Full, canSeePrices: boolean): Promise<OrderView> {
    const userIds = [o.createdBy, o.pickerId, ...o.events.map((e) => e.userId)].filter((x): x is string => !!x);
    const [customer, users] = await Promise.all([
      tx.customer.findUnique({ where: { id: o.customerId }, select: { name: true } }),
      tx.user.findMany({ where: { id: { in: [...new Set(userIds)] } }, select: { id: true, name: true } }),
    ]);
    const name = new Map(users.map((u) => [u.id, u.name]));
    const person = (id: string | null) => (id ? { id, name: name.get(id) ?? 'Unknown' } : null);
    const subtotal = o.items.reduce((s, i) => s.add(lineTotal(i)), dec(0));
    return {
      id: o.id, number: o.number, status: o.status, isUrgent: o.isUrgent, customerId: o.customerId, customerName: customer?.name ?? '',
      notes: o.notes,
      items: o.items.map((i) => ({
        id: i.id, lineNo: i.lineNo, productId: i.productId, sku: i.sku, description: i.description, unitId: i.unitId, unitCode: i.unitCode,
        quantity: f(i.quantity), pickedQuantity: f(i.pickedQuantity), isShort: i.isShort, shortReason: i.shortReason,
        unitPrice: canSeePrices ? f(i.unitPrice) : null, discountPercent: canSeePrices ? f(i.discountPercent) : null,
        lineTotal: canSeePrices ? f(lineTotal(i)) : null,
      })),
      subtotal: canSeePrices ? f(subtotal) : null,
      itemsPicked: o.items.filter(isLineDone).length, itemsTotal: o.items.length,
      createdBy: person(o.createdBy), picker: person(o.pickerId),
      createdAt: o.createdAt.toISOString(), pickingStartedAt: o.pickingStartedAt?.toISOString() ?? null, readyAt: o.readyAt?.toISOString() ?? null,
      cancelledAt: o.cancelledAt?.toISOString() ?? null, cancelReason: o.cancelReason, invoiceId: o.invoiceId, version: o.version,
      events: o.events.map((e) => ({ type: e.type, at: e.createdAt.toISOString(), by: e.userId ? name.get(e.userId) ?? null : null, data: e.data })),
    };
  }

  private canSee = (ctx: RequestContext) => ctx.permissions.has('pricing.read');

  private async load(tx: Tx, tenantId: string, id: string): Promise<Full> {
    const o = await tx.order.findFirst({ where: { tenantId, id }, include });
    if (!o) throw new NotFoundException('Order not found');
    return o;
  }

  private async lock(tx: Tx, tenantId: string, id: string): Promise<Full> {
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid FOR UPDATE`;
    return this.load(tx, tenantId, id);
  }

  private event(tx: Tx, o: { id: string; tenantId?: string }, tenantId: string, type: string, userId: string, data?: Prisma.InputJsonValue) {
    return tx.orderEvent.create({ data: { tenantId, orderId: o.id, type, userId, data } });
  }

  /** Live event + inbox + push, only after the transaction has committed. */
  private async announce(tenantId: string, event: OrderEventName, o: Full, ctx: RequestContext) {
    const [customer, actor] = await Promise.all([
      this.prisma.customer.findUnique({ where: { id: o.customerId }, select: { name: true } }),
      this.prisma.user.findUnique({ where: { id: ctx.userId }, select: { name: true } }),
    ]);
    await this.notifications.orderEvent({
      tenantId, event, actorUserId: ctx.userId, actorName: actor?.name,
      order: { id: o.id, number: o.number, customerName: customer?.name ?? '', status: o.status, isUrgent: o.isUrgent, itemCount: o.items.length, createdBy: o.createdBy },
    });
  }

  // ───────────── create / cancel ─────────────

  /** Owner places an order: stock is reserved and the warehouse is alerted straight away. */
  async create(ctx: RequestContext, input: CreateOrderRequest, idempotencyKey?: string): Promise<OrderView> {
    let fresh: Full | null = null;
    const result = await this.idempotency.run(ctx.tenantId, 'order.create', idempotencyKey, input, async (tx) => {
      const customer = await tx.customer.findFirst({ where: { tenantId: ctx.tenantId, id: input.customerId } });
      if (!customer) throw new NotFoundException('Customer not found');
      if (!customer.isActive) throw new BusinessRuleException('CUSTOMER_INACTIVE', 'Customer is inactive');
      const warehouseId = await this.inventory.defaultWarehouseId(tx, ctx.tenantId);
      const id = randomUUID();

      const lines: Prisma.OrderItemCreateManyOrderInput[] = [];
      const reserve: { productId: string; baseQty: Dec }[] = [];
      for (const [idx, item] of input.items.entries()) {
        const product = await tx.product.findFirst({ where: { tenantId: ctx.tenantId, id: item.productId }, include: { units: true } });
        if (!product) throw new NotFoundException('Product not found');
        if (!product.isActive) throw new BusinessRuleException('PRODUCT_INACTIVE', `${product.name} is inactive`);
        const pu = product.units.find((u) => u.unitId === item.unitId);
        if (!pu) throw new NotFoundException({ code: 'UNIT_NOT_SOLD', message: `${product.name} is not sold in this unit` });
        const unit = await tx.unit.findUniqueOrThrow({ where: { id: item.unitId } });
        const resolved = await this.pricing.resolve(ctx.tenantId, { customerId: customer.id, productId: product.id, unitId: item.unitId }, tx);
        const priced = await this.pricing.applyRequestedPrice(tx, ctx, resolved, item.unitPrice, { type: 'order', id });
        const qty = dec(item.quantity);
        const base = qty.mul(pu.conversionFactor);
        reserve.push({ productId: product.id, baseQty: base });
        lines.push({
          tenantId: ctx.tenantId, lineNo: idx + 1, productId: product.id, unitId: unit.id, sku: product.sku, description: product.name, unitCode: unit.code,
          quantity: qty, baseQuantity: base, unitPrice: dec(priced.unitPrice), discountPercent: dec(item.discountPercent ?? resolved.discount),
          priceSource: priced.unitPrice === resolved.unitPrice ? resolved.source : 'MANUAL_OVERRIDE',
        });
      }
      // Throws INSUFFICIENT_STOCK (with the shortages) if the warehouse cannot cover the order
      await this.inventory.reserve(tx, ctx, warehouseId, reserve, { type: 'order', id });
      const number = await nextDocumentNumber(tx, ctx.tenantId, 'ORD', today());
      await tx.order.create({
        data: { id, tenantId: ctx.tenantId, number, customerId: customer.id, isUrgent: input.isUrgent, notes: input.notes, warehouseId, createdBy: ctx.userId, items: { create: lines } },
      });
      await this.event(tx, { id }, ctx.tenantId, 'created', ctx.userId);
      await this.audit.record(tx, ctx, { action: 'order.created', entityType: 'order', entityId: id, after: { number, customerId: customer.id, items: lines.length, urgent: input.isUrgent } });
      fresh = await this.load(tx, ctx.tenantId, id);
      return this.view(tx, ctx.tenantId, fresh, this.canSee(ctx));
    });
    // `fresh` stays null when this was an idempotent replay, so a retry never alerts twice
    if (fresh) await this.announce(ctx.tenantId, 'order.created', fresh, ctx);
    return result;
  }

  async cancel(ctx: RequestContext, id: string, reason: string): Promise<OrderView> {
    const { updated } = await this.prisma.$transaction(async (tx) => {
      const o = await this.lock(tx, ctx.tenantId, id);
      if (o.status === 'CANCELLED' || o.status === 'INVOICED') throw new BusinessRuleException('ORDER_NOT_CANCELLABLE', `A ${o.status.toLowerCase()} order cannot be cancelled`);
      await this.inventory.release(tx, ctx, { type: 'order', id });
      await tx.order.update({ where: { id }, data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: reason, version: { increment: 1 } } });
      await this.event(tx, o, ctx.tenantId, 'cancelled', ctx.userId, { reason });
      await this.audit.record(tx, ctx, { action: 'order.cancelled', entityType: 'order', entityId: id, before: { status: o.status }, after: { reason } });
      return { updated: await this.load(tx, ctx.tenantId, id) };
    });
    await this.announce(ctx.tenantId, 'order.cancelled', updated, ctx);
    return this.view(this.prisma, ctx.tenantId, updated, this.canSee(ctx));
  }

  // ───────────── packing ─────────────

  /** Worker (or the owner, if he is in the warehouse) starts packing. */
  async start(ctx: RequestContext, id: string, takeover: boolean): Promise<OrderView> {
    const updated = await this.prisma.$transaction(async (tx) => {
      const o = await this.lock(tx, ctx.tenantId, id);
      if (o.status === 'PICKING' && o.pickerId === ctx.userId) return o; // already yours: idempotent
      if (o.status === 'PICKING' && !takeover) {
        const picker = await tx.user.findUnique({ where: { id: o.pickerId! }, select: { name: true } });
        throw new ConflictException({ code: 'ORDER_BEING_PACKED', message: `${picker?.name ?? 'Someone'} is already packing this order`, picker: picker?.name });
      }
      if (o.status !== 'PENDING' && o.status !== 'PICKING') throw new BusinessRuleException('ORDER_NOT_PACKABLE', `This order is ${o.status.toLowerCase()}`);
      await tx.order.update({ where: { id }, data: { status: 'PICKING', pickerId: ctx.userId, pickingStartedAt: o.pickingStartedAt ?? new Date(), version: { increment: 1 } } });
      await this.event(tx, o, ctx.tenantId, o.status === 'PICKING' ? 'taken_over' : 'picking_started', ctx.userId);
      await this.audit.record(tx, ctx, { action: 'order.picking_started', entityType: 'order', entityId: id, after: { takeover } });
      return this.load(tx, ctx.tenantId, id);
    });
    await this.announce(ctx.tenantId, 'order.picking_started', updated, ctx);
    return this.view(this.prisma, ctx.tenantId, updated, this.canSee(ctx));
  }

  private assertPacking(o: Full, ctx: RequestContext) {
    // Distinct code so apps can show "stop packing" without parsing the message
    if (o.status === 'CANCELLED') throw new BusinessRuleException('ORDER_CANCELLED', 'This order is cancelled');
    if (o.status !== 'PICKING') throw new BusinessRuleException('ORDER_NOT_BEING_PACKED', o.status === 'PENDING' ? 'Start packing first' : `This order is ${o.status.toLowerCase()}`);
    if (o.pickerId !== ctx.userId) throw new ForbiddenException({ code: 'NOT_YOUR_ORDER', message: 'Someone else is packing this order' });
  }

  /** Scanning one package QR counts one unit (in the order line's unit) of that product. */
  async scan(ctx: RequestContext, id: string, input: ScanItemRequest): Promise<{ order: OrderView; matched: { itemId: string; sku: string; description: string } }> {
    const { updated, item } = await this.prisma.$transaction(async (tx) => {
      const o = await this.lock(tx, ctx.tenantId, id);
      this.assertPacking(o, ctx);
      const product = await tx.product.findFirst({
        where: { tenantId: ctx.tenantId, OR: [{ barcodes: { some: { code: input.code } } }, { sku: input.code.toUpperCase() }] },
        select: { id: true, sku: true, name: true },
      });
      if (!product) throw new NotFoundException({ code: 'UNKNOWN_CODE', message: 'This code does not match any product' });
      const lines = o.items.filter((i) => i.productId === product.id);
      if (!lines.length) throw new BusinessRuleException('WRONG_ITEM', `${product.name} (${product.sku}) is not on this order`, { sku: product.sku });
      const qty = dec(input.quantity ?? 1);
      const target = lines.find((l) => l.pickedQuantity.lessThan(l.quantity));
      if (!target) throw new BusinessRuleException('ALREADY_COMPLETE', `${product.name} is already fully packed`, { sku: product.sku });
      const remaining = target.quantity.sub(target.pickedQuantity);
      if (qty.greaterThan(remaining)) throw new BusinessRuleException('OVER_PICK', `Only ${remaining.toFixed(0)} more ${target.unitCode} of ${product.name} needed`, { remaining: f(remaining) });
      const picked = target.pickedQuantity.add(qty);
      // Reaching the full quantity clears an earlier "short" flag
      await tx.orderItem.update({ where: { id: target.id }, data: { pickedQuantity: picked, ...(picked.greaterThanOrEqualTo(target.quantity) ? { isShort: false, shortReason: null } : {}) } });
      return { updated: await this.load(tx, ctx.tenantId, id), item: target };
    });
    await this.announce(ctx.tenantId, 'order.updated', updated, ctx); // progress hint for other screens; no inbox entry or push
    return { order: await this.view(this.prisma, ctx.tenantId, updated, this.canSee(ctx)), matched: { itemId: item.id, sku: item.sku, description: item.description } };
  }

  /** Type in a count, or undo a wrong scan. */
  async setPicked(ctx: RequestContext, id: string, itemId: string, quantity: string): Promise<OrderView> {
    const updated = await this.prisma.$transaction(async (tx) => {
      const o = await this.lock(tx, ctx.tenantId, id);
      this.assertPacking(o, ctx);
      const item = o.items.find((i) => i.id === itemId);
      if (!item) throw new NotFoundException('Order line not found');
      const q = dec(quantity);
      if (q.greaterThan(item.quantity)) throw new BusinessRuleException('OVER_PICK', `The order only needs ${item.quantity.toFixed(0)} ${item.unitCode}`);
      await tx.orderItem.update({ where: { id: itemId }, data: { pickedQuantity: q, ...(q.greaterThanOrEqualTo(item.quantity) ? { isShort: false, shortReason: null } : {}) } });
      return this.load(tx, ctx.tenantId, id);
    });
    await this.announce(ctx.tenantId, 'order.updated', updated, ctx);
    return this.view(this.prisma, ctx.tenantId, updated, this.canSee(ctx));
  }

  async reportShort(ctx: RequestContext, id: string, itemId: string, reason: string): Promise<OrderView> {
    const updated = await this.prisma.$transaction(async (tx) => {
      const o = await this.lock(tx, ctx.tenantId, id);
      this.assertPacking(o, ctx);
      const item = o.items.find((i) => i.id === itemId);
      if (!item) throw new NotFoundException('Order line not found');
      if (item.pickedQuantity.greaterThanOrEqualTo(item.quantity)) throw new BusinessRuleException('NOT_SHORT', 'This line is already fully packed');
      await tx.orderItem.update({ where: { id: itemId }, data: { isShort: true, shortReason: reason } });
      await this.event(tx, o, ctx.tenantId, 'shortage', ctx.userId, { sku: item.sku, ordered: f(item.quantity), packed: f(item.pickedQuantity), reason });
      return this.load(tx, ctx.tenantId, id);
    });
    await this.announce(ctx.tenantId, 'order.updated', updated, ctx);
    return this.view(this.prisma, ctx.tenantId, updated, this.canSee(ctx));
  }

  /** "Order ready": every line is packed or reported short. The owner is alerted. */
  async ready(ctx: RequestContext, id: string): Promise<OrderView> {
    const updated = await this.prisma.$transaction(async (tx) => {
      const o = await this.lock(tx, ctx.tenantId, id);
      this.assertPacking(o, ctx);
      const open = o.items.filter((i) => !isLineDone(i));
      if (open.length) {
        throw new BusinessRuleException('INCOMPLETE_ORDER', `${open.length} item${open.length === 1 ? ' is' : 's are'} not packed yet`, {
          open: open.map((i) => ({ itemId: i.id, sku: i.sku, description: i.description, needed: f(i.quantity.sub(i.pickedQuantity)), unit: i.unitCode })),
        });
      }
      if (o.items.every((i) => i.pickedQuantity.isZero())) throw new BusinessRuleException('NOTHING_PACKED', 'Nothing has been packed. Ask the owner to cancel this order.');
      await tx.order.update({ where: { id }, data: { status: 'READY', readyAt: new Date(), version: { increment: 1 } } });
      const shorts = o.items.filter((i) => i.isShort && i.pickedQuantity.lessThan(i.quantity));
      await this.event(tx, o, ctx.tenantId, 'ready', ctx.userId, shorts.length ? { shortLines: shorts.length } : undefined);
      await this.audit.record(tx, ctx, { action: 'order.ready', entityType: 'order', entityId: id, after: { shortLines: shorts.length } });
      return this.load(tx, ctx.tenantId, id);
    });
    await this.announce(ctx.tenantId, 'order.ready', updated, ctx);
    return this.view(this.prisma, ctx.tenantId, updated, this.canSee(ctx));
  }

  // ───────────── billing ─────────────

  /** Turns a packed order into a bill using what was actually packed and the prices agreed at ordering. */
  async createInvoice(ctx: RequestContext, id: string, post: boolean): Promise<Invoice> {
    if (post && !ctx.permissions.has('invoice.post')) throw new BusinessRuleException('PERMISSION_DENIED', 'You can create the bill but not post it');
    const { invoice, order } = await this.prisma.$transaction(async (tx) => {
      const o = await this.lock(tx, ctx.tenantId, id);
      if (o.status !== 'READY') throw new BusinessRuleException('ORDER_NOT_READY', o.status === 'INVOICED' ? 'This order already has a bill' : 'The order must be packed and ready before billing');
      const inv = await this.invoices.createDraftFromOrder(tx, ctx, {
        orderId: id, customerId: o.customerId, notes: o.notes ?? undefined,
        items: o.items.filter((i) => i.pickedQuantity.greaterThan(0)).map((i) => ({
          productId: i.productId, unitId: i.unitId, quantity: f(i.pickedQuantity), unitPrice: f(i.unitPrice), discountPercent: f(i.discountPercent),
        })),
      });
      if (post) await this.invoices.postInTx(tx, ctx, inv.id);
      await tx.order.update({ where: { id }, data: { status: 'INVOICED', invoiceId: inv.id, version: { increment: 1 } } });
      await this.event(tx, o, ctx.tenantId, 'invoiced', ctx.userId, { invoiceId: inv.id, posted: post });
      await this.audit.record(tx, ctx, { action: 'order.invoiced', entityType: 'order', entityId: id, after: { invoiceId: inv.id, posted: post } });
      return { invoice: await this.invoices.get(ctx.tenantId, inv.id, tx), order: await this.load(tx, ctx.tenantId, id) };
    }, { timeout: 30000 });
    await this.announce(ctx.tenantId, 'order.invoiced', order, ctx);
    return invoice;
  }

  // ───────────── reads ─────────────

  async get(ctx: RequestContext, id: string) {
    return this.view(this.prisma, ctx.tenantId, await this.load(this.prisma, ctx.tenantId, id), this.canSee(ctx));
  }

  async list(ctx: RequestContext, q: z.infer<typeof orderListQuery>) {
    const statuses = (q.statuses ? q.statuses.split(',') : q.status ? [q.status] : []) as Prisma.OrderWhereInput['status'][] & string[];
    const bad = statuses.find((s) => !['PENDING', 'PICKING', 'READY', 'INVOICED', 'CANCELLED'].includes(s as string));
    if (bad) throw new BadRequestException({ code: 'VALIDATION_FAILED', message: `Unknown status ${bad}` });
    const where: Prisma.OrderWhereInput = {
      tenantId: ctx.tenantId, customerId: q.customerId, pickerId: q.mine ? ctx.userId : undefined,
      ...(statuses.length ? { status: { in: statuses as never } } : {}),
      ...(q.search ? { OR: [{ number: { contains: q.search, mode: 'insensitive' } }, { customerId: { in: (await this.prisma.customer.findMany({ where: { tenantId: ctx.tenantId, name: { contains: q.search, mode: 'insensitive' } }, select: { id: true } })).map((c) => c.id) } }] } : {}),
    };
    // The warehouse queue shows urgent orders first, then oldest first; history lists newest first
    const queue = statuses.length > 0 && statuses.every((s) => s === 'PENDING' || s === 'PICKING');
    const [rows, total] = await Promise.all([
      this.prisma.order.findMany({
        where, include: { items: true },
        orderBy: queue ? [{ isUrgent: 'desc' }, { createdAt: 'asc' }] : [{ createdAt: 'desc' }],
        skip: (q.page - 1) * q.pageSize, take: q.pageSize,
      }),
      this.prisma.order.count({ where }),
    ]);
    const customers = await this.prisma.customer.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.customerId))] } }, select: { id: true, name: true } });
    const pickers = await this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.pickerId).filter((x): x is string => !!x) } }, select: { id: true, name: true } });
    const cn = new Map(customers.map((c) => [c.id, c.name])), pn = new Map(pickers.map((u) => [u.id, u.name]));
    const see = this.canSee(ctx);
    const items: OrderSummary[] = rows.map((o) => ({
      id: o.id, number: o.number, status: o.status, isUrgent: o.isUrgent, customerName: cn.get(o.customerId) ?? '', pickerId: o.pickerId,
      itemsTotal: o.items.length, itemsPicked: o.items.filter(isLineDone).length,
      subtotal: see ? f(o.items.reduce((s, i) => s.add(lineTotal(i)), dec(0))) : null,
      createdAt: o.createdAt.toISOString(), picker: o.pickerId ? pn.get(o.pickerId) ?? null : null,
    }));
    return { items, page: q.page, pageSize: q.pageSize, total };
  }
}
