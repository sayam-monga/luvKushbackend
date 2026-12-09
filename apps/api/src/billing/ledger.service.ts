import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { CustomerLedger, CustomerOutstanding, DashboardSummary, LedgerEntry, OutstandingReportRow } from '@wholesaleos/contracts';
import { JournalService } from '../accounting/journal.service';
import { AuditService } from '../audit/audit.service';
import { RequestContext } from '../common/context';
import { daysBetween, isoDate, monthStart, today, toBusinessDate } from '../common/dates';
import { dec } from '../common/decimal';
import { PrismaService } from '../prisma/prisma.service';
import { AllocationService } from './allocation.service';
import { invoiceSummary, paymentInclude, paymentView } from './views';

type Dec = Prisma.Decimal;
const f = (v: Dec) => v.toFixed(4);
const LEDGER_TYPE: Record<string, LedgerEntry['type']> = {
  OPENING_BALANCE: 'OPENING_BALANCE', INVOICE: 'INVOICE', INVOICE_CANCEL: 'INVOICE_CANCELLED', PAYMENT: 'PAYMENT', PAYMENT_REVERSAL: 'PAYMENT_REVERSED',
};

/** Aging buckets by days past due (0 = not yet due). */
function bucketize(rows: { due: Dec; daysOverdue: number }[]) {
  const z = () => dec(0);
  const b = { current: z(), d1_30: z(), d31_60: z(), d61_90: z(), d90_plus: z() };
  for (const r of rows) {
    const k = r.daysOverdue <= 0 ? 'current' : r.daysOverdue <= 30 ? 'd1_30' : r.daysOverdue <= 60 ? 'd31_60' : r.daysOverdue <= 90 ? 'd61_90' : 'd90_plus';
    b[k] = b[k].add(r.due);
  }
  return { current: f(b.current), d1_30: f(b.d1_30), d31_60: f(b.d31_60), d61_90: f(b.d61_90), d90_plus: f(b.d90_plus) };
}

@Injectable()
export class LedgerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly journal: JournalService,
    private readonly allocation: AllocationService,
    private readonly audit: AuditService,
  ) {}

  private async customer(tenantId: string, id: string) {
    const c = await this.prisma.customer.findFirst({ where: { tenantId, id } });
    if (!c) throw new NotFoundException('Customer not found');
    return c;
  }

  /** Customer statement straight from the receivable sub-ledger (the accounting truth). */
  async ledger(tenantId: string, customerId: string, q: { from?: Date; to?: Date }): Promise<CustomerLedger> {
    const c = await this.customer(tenantId, customerId);
    const from = q.from ? toBusinessDate(q.from) : undefined;
    const to = q.to ? toBusinessDate(q.to) : undefined;
    const ar = await this.journal.arAccountId(this.prisma, tenantId);
    const opening = from ? await this.journal.customerBalance(this.prisma, tenantId, customerId, from) : dec(0);
    const lines = await this.prisma.journalLine.findMany({
      where: { tenantId, customerId, accountId: ar, entryDate: { gte: from, lte: to } },
      include: { entry: true },
      orderBy: [{ entryDate: 'asc' }, { createdAt: 'asc' }],
    });
    const invIds = lines.filter((l) => l.entry.sourceType.startsWith('INVOICE') || l.entry.sourceType === 'OPENING_BALANCE').map((l) => l.entry.sourceId!);
    const payIds = lines.filter((l) => l.entry.sourceType.startsWith('PAYMENT') || l.entry.sourceType === 'OPENING_BALANCE').map((l) => l.entry.sourceId!);
    const [invs, pays] = await Promise.all([
      this.prisma.invoice.findMany({ where: { tenantId, id: { in: invIds } }, select: { id: true, number: true } }),
      this.prisma.payment.findMany({ where: { tenantId, id: { in: payIds } }, select: { id: true, number: true } }),
    ]);
    const numbers = new Map([...invs, ...pays].map((d) => [d.id, d.number]));
    let running = opening, totalDebit = dec(0), totalCredit = dec(0);
    const entries: LedgerEntry[] = lines.map((l) => {
      running = running.add(l.debit).sub(l.credit);
      totalDebit = totalDebit.add(l.debit); totalCredit = totalCredit.add(l.credit);
      return {
        date: isoDate(l.entryDate), type: LEDGER_TYPE[l.entry.sourceType] ?? 'ADJUSTMENT',
        documentId: l.entry.sourceId, documentNumber: l.entry.sourceId ? numbers.get(l.entry.sourceId) ?? null : null,
        description: l.entry.narration, debit: f(l.debit), credit: f(l.credit), balance: f(running),
      };
    });
    return {
      customer: { id: c.id, name: c.name, code: c.code, phone: c.phone, paymentTermsDays: c.paymentTermsDays },
      from: from ? isoDate(from) : null, to: to ? isoDate(to) : null,
      openingBalance: f(opening), entries, totalDebit: f(totalDebit), totalCredit: f(totalCredit), closingBalance: f(running),
    };
  }

  async outstanding(tenantId: string, customerId: string): Promise<CustomerOutstanding> {
    const c = await this.customer(tenantId, customerId);
    const [balance, open, payments] = await Promise.all([
      this.journal.customerBalance(this.prisma, tenantId, customerId),
      this.prisma.invoice.findMany({ where: { tenantId, customerId, status: 'POSTED' }, orderBy: [{ dueDate: 'asc' }, { invoiceDate: 'asc' }] }),
      this.prisma.payment.findMany({ where: { tenantId, customerId, status: 'RECORDED' }, include: { allocations: { where: { releasedAt: null } } } }),
    ]);
    const unpaid = open.filter((i) => i.amountPaid.lessThan(i.grandTotal)).map((i) => invoiceSummary(i, c.name));
    const unallocated = payments.reduce((s, p) => s.add(this.allocation.unallocated(p)), dec(0));
    const rows = unpaid.map((i) => ({ due: dec(i.balanceDue), daysOverdue: i.daysOverdue }));
    return {
      customerId, balance: f(balance), unallocatedCredit: f(unallocated),
      overdueAmount: f(rows.filter((r) => r.daysOverdue > 0).reduce((s, r) => s.add(r.due), dec(0))),
      aging: bucketize(rows), openInvoices: unpaid,
    };
  }

  /**
   * Carries over what a customer owed (positive) or had paid in advance (negative)
   * before this system. Allowed once per customer; recorded as a document so payments
   * can be applied against it like any bill.
   */
  async setOpeningBalance(ctx: RequestContext, customerId: string, input: { amount: string; asOf: Date; notes?: string }) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM customers WHERE id = ${customerId}::uuid AND tenant_id = ${ctx.tenantId}::uuid FOR UPDATE`;
      const c = await tx.customer.findFirst({ where: { tenantId: ctx.tenantId, id: customerId } });
      if (!c) throw new NotFoundException('Customer not found');
      const number = `OB/${c.code}`;
      const exists = await tx.invoice.count({ where: { tenantId: ctx.tenantId, number, status: 'POSTED' } })
        + await tx.payment.count({ where: { tenantId: ctx.tenantId, number, status: 'RECORDED' } });
      if (exists) throw new ConflictException({ code: 'OPENING_BALANCE_EXISTS', message: 'Opening balance already set; cancel it first to change it' });
      const amount = dec(input.amount);
      const asOf = toBusinessDate(input.asOf);
      const narration = `Opening balance${input.notes ? `: ${input.notes}` : ''}`;
      let documentId: string;
      if (amount.greaterThan(0)) {
        const zero = dec(0);
        const inv = await tx.invoice.create({
          data: {
            tenantId: ctx.tenantId, number, kind: 'OPENING_BALANCE', status: 'POSTED', customerId, invoiceDate: asOf, dueDate: asOf,
            parties: { seller: null, customer: { name: c.name, code: c.code, gstin: c.gstin, address: null, stateCode: null } } as Prisma.InputJsonValue,
            subtotal: zero, discountTotal: zero, taxableTotal: zero, cgstTotal: zero, sgstTotal: zero, igstTotal: zero, roundOff: zero,
            grandTotal: amount, notes: narration, postedAt: new Date(), createdBy: ctx.userId,
          },
        });
        documentId = inv.id;
        await this.journal.post(tx, ctx, { date: asOf, narration, sourceType: 'OPENING_BALANCE', sourceId: inv.id, lines: [
          { account: 'AR', debit: amount, customerId }, { account: 'OPENING_EQUITY', credit: amount },
        ] });
      } else {
        const p = await tx.payment.create({
          data: { tenantId: ctx.tenantId, number, customerId, paymentDate: asOf, method: 'OTHER', amount: amount.neg(), isOpeningAdvance: true, notes: narration, createdBy: ctx.userId },
        });
        documentId = p.id;
        await this.journal.post(tx, ctx, { date: asOf, narration, sourceType: 'OPENING_BALANCE', sourceId: p.id, lines: [
          { account: 'OPENING_EQUITY', debit: amount.neg() }, { account: 'AR', credit: amount.neg(), customerId },
        ] });
      }
      await this.allocation.applyAdvances(tx, ctx, customerId);
      await this.audit.record(tx, ctx, { action: 'customer.opening_balance_set', entityType: 'customer', entityId: customerId, after: { amount: amount.toFixed(4), asOf: isoDate(asOf), documentId } });
      return { documentId, number, amount: f(amount), asOf: isoDate(asOf) };
    });
  }

  async outstandingReport(tenantId: string): Promise<OutstandingReportRow[]> {
    const ar = await this.journal.arAccountId(this.prisma, tenantId);
    const t = today();
    const [balances, open, lastPay] = await Promise.all([
      this.prisma.$queryRaw<{ customer_id: string; balance: Dec }[]>`
        SELECT customer_id, SUM(debit) - SUM(credit) AS balance FROM journal_lines
        WHERE tenant_id = ${tenantId}::uuid AND account_id = ${ar}::uuid GROUP BY customer_id HAVING SUM(debit) <> SUM(credit)`,
      this.prisma.$queryRaw<{ customer_id: string; due: Dec; due_date: Date }[]>`
        SELECT customer_id, grand_total - amount_paid AS due, due_date FROM invoices
        WHERE tenant_id = ${tenantId}::uuid AND status = 'POSTED' AND amount_paid < grand_total`,
      this.prisma.$queryRaw<{ customer_id: string; last: Date }[]>`
        SELECT customer_id, MAX(payment_date) AS last FROM payments
        WHERE tenant_id = ${tenantId}::uuid AND status = 'RECORDED' AND NOT is_opening_advance GROUP BY customer_id`,
    ]);
    const customers = await this.prisma.customer.findMany({ where: { tenantId, id: { in: balances.map((b) => b.customer_id) } } });
    const byId = new Map(customers.map((c) => [c.id, c]));
    const last = new Map(lastPay.map((l) => [l.customer_id, l.last]));
    return balances
      .map((b) => {
        const rows = open.filter((o) => o.customer_id === b.customer_id).map((o) => ({ due: dec(o.due), daysOverdue: daysBetween(o.due_date, t) }));
        const c = byId.get(b.customer_id)!;
        return {
          customerId: c.id, customerName: c.name, customerCode: c.code, phone: c.phone, balance: f(dec(b.balance)),
          overdueAmount: f(rows.filter((r) => r.daysOverdue > 0).reduce((s, r) => s.add(r.due), dec(0))),
          aging: bucketize(rows), lastPaymentDate: last.has(c.id) ? isoDate(last.get(c.id)!) : null,
        };
      })
      .sort((a, b) => dec(b.balance).comparedTo(dec(a.balance)));
  }

  async dashboard(tenantId: string): Promise<DashboardSummary> {
    const t = today(), m = monthStart(t);
    const ar = await this.journal.arAccountId(this.prisma, tenantId);
    const sales = (from: Date) => this.prisma.invoice.aggregate({ where: { tenantId, kind: 'TAX_INVOICE', status: 'POSTED', invoiceDate: { gte: from, lte: t } }, _sum: { grandTotal: true } });
    const collected = (from: Date) => this.prisma.payment.aggregate({ where: { tenantId, status: 'RECORDED', isOpeningAdvance: false, paymentDate: { gte: from, lte: t } }, _sum: { amount: true } });
    const [ts, ms, tc, mc, arSum, overdue, dueToday, low, recentInv, recentPay, cheques] = await Promise.all([
      sales(t), sales(m), collected(t), collected(m),
      this.prisma.$queryRaw<{ owed: Dec | null; advance: Dec | null }[]>`
        SELECT COALESCE(SUM(GREATEST(b, 0)), 0) AS owed, COALESCE(SUM(GREATEST(-b, 0)), 0) AS advance FROM (
          SELECT SUM(debit) - SUM(credit) AS b FROM journal_lines
          WHERE tenant_id = ${tenantId}::uuid AND account_id = ${ar}::uuid GROUP BY customer_id) t`,
      this.prisma.$queryRaw<{ s: Dec | null }[]>`SELECT SUM(grand_total - amount_paid) AS s FROM invoices WHERE tenant_id = ${tenantId}::uuid AND status = 'POSTED' AND amount_paid < grand_total AND due_date < ${t}`,
      this.prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM invoices WHERE tenant_id = ${tenantId}::uuid AND status = 'POSTED' AND amount_paid < grand_total AND due_date = ${t}`,
      this.prisma.$queryRaw<{ n: bigint }[]>`
        SELECT count(*) AS n FROM products p LEFT JOIN stock_balances b ON b.product_id = p.id
        WHERE p.tenant_id = ${tenantId}::uuid AND p.is_active AND p.low_stock_threshold IS NOT NULL
          AND COALESCE(b.physical_qty,0) - COALESCE(b.reserved_qty,0) <= p.low_stock_threshold`,
      this.prisma.invoice.findMany({ where: { tenantId, kind: 'TAX_INVOICE', status: { not: 'DRAFT' } }, orderBy: { postedAt: 'desc' }, take: 5 }),
      this.prisma.payment.findMany({ where: { tenantId, isOpeningAdvance: false }, include: paymentInclude, orderBy: { createdAt: 'desc' }, take: 5 }),
      this.prisma.payment.aggregate({ where: { tenantId, status: 'RECORDED', chequeStatus: { in: ['IN_HAND', 'DEPOSITED'] } }, _sum: { amount: true }, _count: true }),
    ]);
    const names = new Map((await this.prisma.customer.findMany({
      where: { tenantId, id: { in: [...recentInv.map((i) => i.customerId), ...recentPay.map((p) => p.customerId)] } }, select: { id: true, name: true },
    })).map((c) => [c.id, c.name]));
    const z = (v: Dec | null | undefined) => f(dec(v ?? 0));
    return {
      todaySales: z(ts._sum.grandTotal), monthSales: z(ms._sum.grandTotal),
      todayCollections: z(tc._sum.amount), monthCollections: z(mc._sum.amount),
      totalReceivable: z(arSum[0]?.owed), advancesHeld: z(arSum[0]?.advance),
      overdueReceivable: z(overdue[0]?.s), invoicesDueToday: Number(dueToday[0].n), lowStockCount: Number(low[0].n),
      chequesInHandAmount: z(cheques._sum.amount), chequesInHandCount: cheques._count,
      recentInvoices: recentInv.map((i) => invoiceSummary(i, names.get(i.customerId) ?? '')),
      recentPayments: recentPay.map((p) => paymentView(p, names.get(p.customerId) ?? '')),
    };
  }
}
