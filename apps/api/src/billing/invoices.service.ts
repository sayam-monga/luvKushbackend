import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { CreateInvoiceRequest, Invoice, InvoiceItemInput, UpdateInvoiceRequest } from '@wholesaleos/contracts';
import { invoiceListQuery } from '@wholesaleos/contracts';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import { JournalService } from '../accounting/journal.service';
import { nextDocumentNumber } from '../accounting/sequence';
import { AuditService } from '../audit/audit.service';
import { RequestContext } from '../common/context';
import { addDays, today, toBusinessDate } from '../common/dates';
import { dec } from '../common/decimal';
import { BusinessRuleException, StaleVersionException } from '../common/errors';
import { IdempotencyService } from '../common/idempotency';
import { InventoryService } from '../inventory/inventory.service';
import { PricingService } from '../pricing/pricing.service';
import { PrismaService, Tx } from '../prisma/prisma.service';
import { AllocationService } from './allocation.service';
import { computeInvoice, isInterState } from './compute';
import { invoiceInclude, invoiceSummary, invoiceView, Parties } from './views';

@Injectable()
export class InvoicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly pricing: PricingService,
    private readonly inventory: InventoryService,
    private readonly journal: JournalService,
    private readonly allocation: AllocationService,
    private readonly idempotency: IdempotencyService,
  ) {}

  /** Current seller/buyer details. Frozen into the invoice when it is posted. */
  async parties(tx: Tx, tenantId: string, customerId: string): Promise<Parties & { buyerState: string | null }> {
    const [tenant, c] = await Promise.all([
      tx.tenant.findUniqueOrThrow({ where: { id: tenantId } }),
      tx.customer.findFirst({ where: { tenantId, id: customerId }, include: { addresses: true } }),
    ]);
    if (!c) throw new NotFoundException('Customer not found');
    const addr = c.addresses.find((a) => a.type === 'BILLING') ?? c.addresses[0];
    // GSTIN's first two digits are the state code, which is the most reliable place of supply
    const buyerState = c.gstin?.slice(0, 2) ?? addr?.stateCode ?? null;
    return {
      seller: { name: tenant.name, gstin: tenant.gstin, stateCode: tenant.gstin?.slice(0, 2) ?? tenant.stateCode },
      customer: {
        name: c.name, code: c.code, gstin: c.gstin, stateCode: buyerState,
        address: addr ? [addr.line1, addr.line2, addr.city, addr.state, addr.pincode].filter(Boolean).join(', ') : null,
      },
      buyerState,
    };
  }

  /** Prices every line through the pricing engine and computes GST totals. */
  private async buildContent(tx: Tx, ctx: RequestContext, invoiceId: string, customerId: string, input: { invoiceDate?: Date; dueDate?: Date; items: InvoiceItemInput[]; notes?: string }, opts: { trustedPrices?: boolean } = {}) {
    const customer = await tx.customer.findFirst({ where: { tenantId: ctx.tenantId, id: customerId } });
    if (!customer) throw new NotFoundException('Customer not found');
    if (!customer.isActive) throw new BusinessRuleException('CUSTOMER_INACTIVE', 'Customer is inactive');
    const parties = await this.parties(tx, ctx.tenantId, customerId);
    const inter = isInterState(parties.seller.stateCode, parties.buyerState);
    const invoiceDate = toBusinessDate(input.invoiceDate ?? new Date());
    const dueDate = input.dueDate ? toBusinessDate(input.dueDate) : addDays(invoiceDate, customer.paymentTermsDays ?? 0);
    if (dueDate < invoiceDate) throw new BadRequestException({ code: 'DUE_BEFORE_INVOICE', message: 'Due date cannot be before the invoice date' });

    const gstEnabled = (await tx.tenantSetting.findUnique({ where: { tenantId_key: { tenantId: ctx.tenantId, key: 'gst.enabled' } } }))?.value === true;
    const lines = [];
    for (const item of input.items) {
      const product = await tx.product.findFirst({ where: { tenantId: ctx.tenantId, id: item.productId }, include: { units: true } });
      if (!product) throw new NotFoundException('Product not found');
      if (!product.isActive) throw new BusinessRuleException('PRODUCT_INACTIVE', `${product.name} is inactive`);
      const pu = product.units.find((u) => u.unitId === item.unitId);
      if (!pu) throw new NotFoundException({ code: 'UNIT_NOT_SOLD', message: `${product.name} is not sold in this unit` });
      const unit = await tx.unit.findUniqueOrThrow({ where: { id: item.unitId } });
      const resolved = await this.pricing.resolve(ctx.tenantId, { customerId, productId: item.productId, unitId: item.unitId }, tx);
      // Bills made from a packed order use the price agreed when the order was placed (no override check)
      const priced = opts.trustedPrices && item.unitPrice !== undefined
        ? { ...resolved, unitPrice: dec(item.unitPrice).toFixed(4) }
        : await this.pricing.applyRequestedPrice(tx, ctx, resolved, item.unitPrice, { type: 'invoice', id: invoiceId });
      lines.push({
        product, unit, pu, quantity: dec(item.quantity), unitPrice: dec(priced.unitPrice),
        discountPercent: dec(item.discountPercent ?? resolved.discount),
        // With GST switched off every line is taxed at 0, so totals are simply qty × rate − discount
        taxRate: gstEnabled ? dec(resolved.taxRate) : dec(0),
        priceSource: opts.trustedPrices ? 'ORDER' : priced.unitPrice === resolved.unitPrice ? resolved.source : 'MANUAL_OVERRIDE',
      });
    }
    const totals = computeInvoice(lines, inter);
    const items = lines.map((l, i) => ({
      tenantId: ctx.tenantId, lineNo: i + 1, productId: l.product.id, unitId: l.unit.id, sku: l.product.sku, description: l.product.name,
      hsnCode: l.product.hsnCode, unitCode: l.unit.code, quantity: l.quantity, baseQuantity: l.quantity.mul(l.pu.conversionFactor),
      unitPrice: l.unitPrice, discountPercent: l.discountPercent, taxRate: l.taxRate, taxableAmount: totals.lines[i].taxable,
      cgst: totals.lines[i].cgst, sgst: totals.lines[i].sgst, igst: totals.lines[i].igst, lineTotal: totals.lines[i].lineTotal, priceSource: l.priceSource,
    }));
    const { buyerState: _b, ...snapshot } = parties;
    return {
      header: {
        invoiceDate, dueDate, isInterState: inter, notes: input.notes ?? null, parties: snapshot as unknown as Prisma.InputJsonValue,
        subtotal: totals.subtotal, discountTotal: totals.discountTotal, taxableTotal: totals.taxableTotal,
        cgstTotal: totals.cgstTotal, sgstTotal: totals.sgstTotal, igstTotal: totals.igstTotal, roundOff: totals.roundOff, grandTotal: totals.grandTotal,
      },
      items,
    };
  }

  private async load(tx: Tx, tenantId: string, id: string) {
    const inv = await tx.invoice.findFirst({ where: { tenantId, id }, include: invoiceInclude });
    if (!inv) throw new NotFoundException('Invoice not found');
    return inv;
  }

  /** Row-locks the invoice for the rest of the transaction. */
  private async lock(tx: Tx, tenantId: string, id: string) {
    await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid FOR UPDATE`;
    return this.load(tx, tenantId, id);
  }

  async create(ctx: RequestContext, input: CreateInvoiceRequest, idempotencyKey?: string): Promise<Invoice> {
    if (input.post && !ctx.permissions.has('invoice.post')) {
      throw new BusinessRuleException('PERMISSION_DENIED', 'You can save drafts but not post invoices');
    }
    return this.idempotency.run(ctx.tenantId, 'invoice.create', idempotencyKey, input, async (tx) => {
      const id = randomUUID();
      const { header, items } = await this.buildContent(tx, ctx, id, input.customerId, input);
      await tx.invoice.create({ data: { id, tenantId: ctx.tenantId, customerId: input.customerId, createdBy: ctx.userId, ...header, items: { create: items } } });
      await this.audit.record(tx, ctx, { action: 'invoice.draft_created', entityType: 'invoice', entityId: id, after: { grandTotal: header.grandTotal.toFixed(4) } });
      if (input.post) await this.postInTx(tx, ctx, id);
      return invoiceView(await this.load(tx, ctx.tenantId, id));
    });
  }

  /** Draft bill for a packed order, inside the caller's transaction. */
  async createDraftFromOrder(tx: Tx, ctx: RequestContext, o: { orderId: string; customerId: string; items: InvoiceItemInput[]; notes?: string }) {
    const id = randomUUID();
    const { header, items } = await this.buildContent(tx, ctx, id, o.customerId, { items: o.items, notes: o.notes }, { trustedPrices: true });
    const inv = await tx.invoice.create({ data: { id, tenantId: ctx.tenantId, customerId: o.customerId, orderId: o.orderId, createdBy: ctx.userId, ...header, items: { create: items } } });
    await this.audit.record(tx, ctx, { action: 'invoice.draft_created', entityType: 'invoice', entityId: id, after: { grandTotal: header.grandTotal.toFixed(4), orderId: o.orderId } });
    return inv;
  }

  async updateDraft(ctx: RequestContext, id: string, input: UpdateInvoiceRequest): Promise<Invoice> {
    return this.prisma.$transaction(async (tx) => {
      const inv = await this.lock(tx, ctx.tenantId, id);
      if (inv.status !== 'DRAFT') throw new BusinessRuleException('INVOICE_NOT_DRAFT', 'Only draft invoices can be edited');
      if (inv.version !== input.version) throw new StaleVersionException('Invoice', inv.version);
      const { header, items } = await this.buildContent(tx, ctx, id, inv.customerId, input);
      await tx.invoiceItem.deleteMany({ where: { invoiceId: id } });
      await tx.invoice.update({ where: { id }, data: { ...header, version: { increment: 1 }, items: { create: items } } });
      await this.audit.record(tx, ctx, { action: 'invoice.draft_updated', entityType: 'invoice', entityId: id, before: { grandTotal: inv.grandTotal.toFixed(4) }, after: { grandTotal: header.grandTotal.toFixed(4) } });
      return invoiceView(await this.load(tx, ctx.tenantId, id));
    });
  }

  async deleteDraft(ctx: RequestContext, id: string) {
    await this.prisma.$transaction(async (tx) => {
      const inv = await this.lock(tx, ctx.tenantId, id);
      if (inv.status !== 'DRAFT') throw new BusinessRuleException('INVOICE_NOT_DRAFT', 'Posted invoices cannot be deleted; cancel them instead');
      await tx.invoice.delete({ where: { id } });
      // A bill deleted before posting puts its order back to READY so it can be billed again
      if (inv.orderId) await tx.order.updateMany({ where: { id: inv.orderId, tenantId: ctx.tenantId, invoiceId: id }, data: { status: 'READY', invoiceId: null } });
      await this.audit.record(tx, ctx, { action: 'invoice.draft_deleted', entityType: 'invoice', entityId: id, before: { grandTotal: inv.grandTotal.toFixed(4) } });
    });
  }

  post(ctx: RequestContext, id: string): Promise<Invoice> {
    return this.prisma.$transaction(async (tx) => {
      await this.postInTx(tx, ctx, id);
      return invoiceView(await this.load(tx, ctx.tenantId, id));
    }, { timeout: 20000 });
  }

  /**
   * Posting = the bill becomes a legal, immutable document:
   * number assigned, parties frozen, stock deducted, receivable booked, advances applied.
   */
  async postInTx(tx: Tx, ctx: RequestContext, id: string) {
    const inv = await this.lock(tx, ctx.tenantId, id);
    if (inv.status !== 'DRAFT') throw new BusinessRuleException('INVOICE_NOT_DRAFT', 'Invoice is already posted or cancelled');
    if (!inv.items.length) throw new BusinessRuleException('INVOICE_EMPTY', 'Invoice has no items');

    // The order reserved this stock; free the reservation first so the deduction below is not blocked by it
    if (inv.orderId) await this.inventory.release(tx, ctx, { type: 'order', id: inv.orderId });
    // The deduction below now covers what was packed; those box quantities are no longer 'in an open order'
    if (inv.orderId) await tx.orderItemPick.updateMany({ where: { tenantId: ctx.tenantId, releasedAt: null, consumedAt: null, orderItem: { orderId: inv.orderId } }, data: { consumedAt: new Date() } });
    // Stock out, in product-id order so concurrent postings lock rows consistently
    const warehouseId = await this.inventory.defaultWarehouseId(tx, ctx.tenantId);
    for (const item of [...inv.items].sort((a, b) => a.productId.localeCompare(b.productId))) {
      await this.inventory.applyMovement(tx, ctx, {
        warehouseId, productId: item.productId, type: 'SALES_INVOICE', baseQty: item.baseQuantity.neg(),
        enteredQty: item.quantity.neg(), enteredUnitId: item.unitId, referenceType: 'invoice', referenceId: id,
      });
    }

    const customer = await tx.customer.findUniqueOrThrow({ where: { id: inv.customerId } });
    const warnings: Invoice['warnings'] = [];

    const number = await nextDocumentNumber(tx, ctx.tenantId, 'INV', inv.invoiceDate);
    const { buyerState: _b, ...parties } = await this.parties(tx, ctx.tenantId, inv.customerId);
    await this.journal.post(tx, ctx, {
      date: inv.invoiceDate, narration: `Sales invoice ${number} to ${customer.name}`, sourceType: 'INVOICE', sourceId: id,
      lines: [
        { account: 'AR', debit: inv.grandTotal, customerId: inv.customerId },
        { account: 'SALES', credit: inv.taxableTotal },
        { account: 'GST_OUT_CGST', credit: inv.cgstTotal },
        { account: 'GST_OUT_SGST', credit: inv.sgstTotal },
        { account: 'GST_OUT_IGST', credit: inv.igstTotal },
        inv.roundOff.isNegative() ? { account: 'ROUND_OFF', debit: inv.roundOff.neg() } : { account: 'ROUND_OFF', credit: inv.roundOff },
      ],
    });
    await tx.invoice.update({
      where: { id },
      data: { status: 'POSTED', number, postedAt: new Date(), parties: parties as unknown as Prisma.InputJsonValue, warnings: warnings as unknown as Prisma.InputJsonValue, version: { increment: 1 } },
    });
    await this.allocation.applyAdvances(tx, ctx, inv.customerId);
    await this.audit.record(tx, ctx, { action: 'invoice.posted', entityType: 'invoice', entityId: id, after: { number, grandTotal: inv.grandTotal.toFixed(4), warnings } });
  }

  /** Cancellation reverses everything posting did; payments applied to it become advances. */
  cancel(ctx: RequestContext, id: string, reason: string): Promise<Invoice> {
    return this.prisma.$transaction(async (tx) => {
      const inv = await this.lock(tx, ctx.tenantId, id);
      if (inv.status !== 'POSTED') throw new BusinessRuleException('INVOICE_NOT_POSTED', 'Only posted invoices can be cancelled');
      await this.allocation.releaseForInvoice(tx, ctx.tenantId, id);
      await this.journal.reverseSource(tx, ctx, inv.kind === 'OPENING_BALANCE' ? 'OPENING_BALANCE' : 'INVOICE', id, today(), `Cancelled ${inv.number}: ${reason}`, 'INVOICE_CANCEL');
      if (inv.kind === 'TAX_INVOICE') {
        const warehouseId = await this.inventory.defaultWarehouseId(tx, ctx.tenantId);
        for (const item of [...inv.items].sort((a, b) => a.productId.localeCompare(b.productId))) {
          await this.inventory.applyMovement(tx, ctx, {
            warehouseId, productId: item.productId, type: 'SALES_INVOICE_CANCEL', baseQty: item.baseQuantity, enteredQty: item.quantity,
            enteredUnitId: item.unitId, referenceType: 'invoice', referenceId: id, reason: `Cancelled ${inv.number}`,
          });
        }
      }
      await tx.invoice.update({ where: { id }, data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: reason, version: { increment: 1 } } });
      // Money released from this bill goes to the customer's other open bills, oldest first
      await this.allocation.applyAdvances(tx, ctx, inv.customerId);
      await this.audit.record(tx, ctx, { action: 'invoice.cancelled', entityType: 'invoice', entityId: id, before: { status: 'POSTED' }, after: { status: 'CANCELLED', reason } });
      return invoiceView(await this.load(tx, ctx.tenantId, id));
    }, { timeout: 20000 });
  }

  async get(tenantId: string, id: string, db: Tx = this.prisma) {
    const inv = await this.load(db, tenantId, id);
    if (inv.status === 'DRAFT') {
      // Drafts show live party details; posted invoices show the frozen snapshot
      const { buyerState: _b, ...parties } = await this.parties(db, tenantId, inv.customerId);
      inv.parties = parties as unknown as Prisma.JsonValue;
    }
    return invoiceView(inv);
  }

  async list(tenantId: string, q: z.infer<typeof invoiceListQuery>) {
    const where: Prisma.InvoiceWhereInput = {
      tenantId, customerId: q.customerId, status: q.status,
      invoiceDate: { gte: q.from ? toBusinessDate(q.from) : undefined, lte: q.to ? toBusinessDate(q.to) : undefined },
      ...(q.search ? { OR: [{ number: { contains: q.search, mode: 'insensitive' } }, { parties: { path: ['customer', 'name'], string_contains: q.search } }] } : {}),
    };
    if (q.overdueOnly) Object.assign(where, { status: 'POSTED', dueDate: { lt: today() } });
    // Payment-status filters compare two columns, which Prisma cannot express; use id pre-filter
    if (q.paymentStatus || q.overdueOnly) {
      const cond = q.paymentStatus === 'PAID' ? Prisma.sql`amount_paid >= grand_total`
        : q.paymentStatus === 'PARTIAL' ? Prisma.sql`amount_paid > 0 AND amount_paid < grand_total`
        : q.paymentStatus === 'UNPAID' ? Prisma.sql`amount_paid = 0 AND grand_total > 0`
        : Prisma.sql`amount_paid < grand_total`;
      const ids = await this.prisma.$queryRaw<{ id: string }[]>`SELECT id FROM invoices WHERE tenant_id = ${tenantId}::uuid AND status = 'POSTED' AND ${cond}`;
      Object.assign(where, { id: { in: ids.map((r) => r.id) } });
      if (q.paymentStatus || q.overdueOnly) where.status = 'POSTED';
      if (q.overdueOnly) where.dueDate = { lt: today() };
    }
    const [rows, total] = await Promise.all([
      this.prisma.invoice.findMany({ where, orderBy: [{ invoiceDate: 'desc' }, { createdAt: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.invoice.count({ where }),
    ]);
    const names = await this.customerNames(tenantId, rows.map((r) => r.customerId));
    return { items: rows.map((r) => invoiceSummary(r, names.get(r.customerId) ?? '')), page: q.page, pageSize: q.pageSize, total };
  }

  async customerNames(tenantId: string, ids: string[]) {
    const cs = await this.prisma.customer.findMany({ where: { tenantId, id: { in: [...new Set(ids)] } }, select: { id: true, name: true } });
    return new Map(cs.map((c) => [c.id, c.name]));
  }
}
