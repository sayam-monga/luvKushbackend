import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Payment, RecordPaymentRequest } from '@wholesaleos/contracts';
import { paymentListQuery } from '@wholesaleos/contracts';
import { z } from 'zod';
import { JournalService } from '../accounting/journal.service';
import { nextDocumentNumber } from '../accounting/sequence';
import { AuditService } from '../audit/audit.service';
import { RequestContext } from '../common/context';
import { isoDate, today, toBusinessDate } from '../common/dates';
import { dec } from '../common/decimal';
import { BusinessRuleException } from '../common/errors';
import { IdempotencyService } from '../common/idempotency';
import { PrismaService, Tx } from '../prisma/prisma.service';
import { AllocationService } from './allocation.service';
import { paymentInclude, paymentView } from './views';

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly journal: JournalService,
    private readonly allocation: AllocationService,
    private readonly idempotency: IdempotencyService,
  ) {}

  private async view(tx: Tx, tenantId: string, id: string): Promise<Payment> {
    const p = await tx.payment.findFirst({ where: { tenantId, id }, include: paymentInclude });
    if (!p) throw new NotFoundException('Payment not found');
    const c = await tx.customer.findUniqueOrThrow({ where: { id: p.customerId }, select: { name: true } });
    return paymentView(p, c.name);
  }

  /** Manual collection (cash, cheque, UPI, transfer): books the money and settles bills. */
  record(ctx: RequestContext, input: RecordPaymentRequest, idempotencyKey?: string): Promise<Payment> {
    return this.idempotency.run(ctx.tenantId, 'payment.record', idempotencyKey, input, async (tx) => {
      const customer = await tx.customer.findFirst({ where: { tenantId: ctx.tenantId, id: input.customerId } });
      if (!customer) throw new NotFoundException('Customer not found');
      const paymentDate = toBusinessDate(input.paymentDate ?? new Date());
      if (paymentDate > today()) throw new BadRequestException({ code: 'FUTURE_DATE', message: 'Payment date cannot be in the future' });
      const amount = dec(input.amount);
      const number = await nextDocumentNumber(tx, ctx.tenantId, 'RCPT', paymentDate);
      const p = await tx.payment.create({
        data: {
          tenantId: ctx.tenantId, number, customerId: customer.id, paymentDate, method: input.method, amount,
          reference: input.reference, bankName: input.bankName, chequeDate: input.chequeDate ? toBusinessDate(input.chequeDate) : null,
          chequeStatus: input.method === 'CHEQUE' ? 'IN_HAND' : null,
          notes: input.notes, createdBy: ctx.userId,
        },
      });
      await this.journal.post(tx, ctx, {
        date: paymentDate, sourceType: 'PAYMENT', sourceId: p.id,
        narration: `${input.method.replace('_', ' ').toLowerCase()} received from ${customer.name}${input.reference ? ` (${input.reference})` : ''}`,
        lines: [
          // A cheque is not money in the bank until it clears
          { account: input.method === 'CASH' ? 'CASH' : input.method === 'CHEQUE' ? 'CHEQUES_IN_HAND' : 'BANK', debit: amount },
          { account: 'AR', credit: amount, customerId: customer.id },
        ],
      });
      await this.allocation.lockPayment(tx, ctx.tenantId, p.id);
      const made = await this.allocation.allocate(tx, ctx, p, amount, input.allocations);
      await this.audit.record(tx, ctx, { action: 'payment.recorded', entityType: 'payment', entityId: p.id, after: {
        number, amount: amount.toFixed(4), method: input.method, allocations: made.map((m) => ({ invoiceId: m.invoiceId, amount: m.amount.toFixed(4) })),
      } });
      return this.view(tx, ctx.tenantId, p.id);
    });
  }

  /** Applies a payment's remaining (advance) amount to bills. */
  allocate(ctx: RequestContext, id: string, allocations?: { invoiceId: string; amount: string }[]): Promise<Payment> {
    return this.prisma.$transaction(async (tx) => {
      const p = await this.allocation.lockPayment(tx, ctx.tenantId, id);
      if (!p) throw new NotFoundException('Payment not found');
      if (p.status !== 'RECORDED') throw new BusinessRuleException('PAYMENT_REVERSED', 'This payment has been reversed');
      const free = this.allocation.unallocated(p);
      if (!free.greaterThan(0)) throw new BusinessRuleException('NOTHING_TO_ALLOCATE', 'This payment is already fully applied');
      const made = await this.allocation.allocate(tx, ctx, p, free, allocations);
      if (!made.length) throw new BusinessRuleException('NO_OPEN_INVOICES', 'This customer has no unpaid bills');
      await this.audit.record(tx, ctx, { action: 'payment.allocated', entityType: 'payment', entityId: id, after: made.map((m) => ({ invoiceId: m.invoiceId, amount: m.amount.toFixed(4) })) });
      return this.view(tx, ctx.tenantId, id);
    });
  }

  /** Reversal (wrong entry) or cheque bounce: bills become due again and the ledger is debited back. */
  reverse(ctx: RequestContext, id: string, reason: string, bounced: boolean): Promise<Payment> {
    return this.prisma.$transaction(async (tx) => {
      const p = await this.allocation.lockPayment(tx, ctx.tenantId, id);
      if (!p) throw new NotFoundException('Payment not found');
      if (p.status !== 'RECORDED') throw new BusinessRuleException('PAYMENT_REVERSED', 'This payment has already been reversed');
      if (bounced && p.method !== 'CHEQUE') throw new BadRequestException({ code: 'NOT_A_CHEQUE', message: 'Only cheque payments can bounce' });
      if (bounced && p.chequeStatus === 'CLEARED') {
        throw new BusinessRuleException('CHEQUE_ALREADY_CLEARED', 'This cheque has already cleared; reverse the payment instead');
      }
      await this.allocation.releaseForPayment(tx, ctx.tenantId, id);
      const label = bounced ? `Cheque ${p.reference} bounced` : `Reversed ${p.number}`;
      // Undo the clearance first (bank → cheques in hand), then the receipt itself
      await this.journal.reverseSource(tx, ctx, 'CHEQUE_CLEARANCE', id, today(), `${label}: ${reason}`, 'CHEQUE_CLEARANCE_REVERSAL');
      await this.journal.reverseSource(tx, ctx, p.isOpeningAdvance ? 'OPENING_BALANCE' : 'PAYMENT', id, today(), `${label}: ${reason}`, 'PAYMENT_REVERSAL');
      await tx.payment.update({
        where: { id },
        data: { status: bounced ? 'BOUNCED' : 'REVERSED', reversalReason: reason, reversedAt: new Date(), ...(bounced ? { chequeStatus: 'BOUNCED' } : {}) },
      });
      // Other unused advances may now cover the reopened bills
      await this.allocation.applyAdvances(tx, ctx, p.customerId);
      await this.audit.record(tx, ctx, { action: bounced ? 'payment.cheque_bounced' : 'payment.reversed', entityType: 'payment', entityId: id, before: { status: 'RECORDED' }, after: { reason } });
      return this.view(tx, ctx.tenantId, id);
    });
  }

  /** Optional step: cheque deposited at the bank, still awaiting clearance. */
  deposit(ctx: RequestContext, id: string, date?: Date): Promise<Payment> {
    return this.prisma.$transaction(async (tx) => {
      const p = await this.lockCheque(tx, ctx, id);
      if (p.chequeStatus !== 'IN_HAND') throw new BusinessRuleException('CHEQUE_NOT_IN_HAND', 'Only cheques in hand can be deposited');
      const on = toBusinessDate(date ?? new Date());
      await tx.payment.update({ where: { id }, data: { chequeStatus: 'DEPOSITED', depositedOn: on } });
      await this.audit.record(tx, ctx, { action: 'cheque.deposited', entityType: 'payment', entityId: id, after: { depositedOn: on } });
      return this.view(tx, ctx.tenantId, id);
    });
  }

  /** Bank has credited the cheque: move the money from Cheques in Hand to Bank. */
  clear(ctx: RequestContext, id: string, date?: Date): Promise<Payment> {
    return this.prisma.$transaction(async (tx) => {
      const p = await this.lockCheque(tx, ctx, id);
      if (p.chequeStatus !== 'IN_HAND' && p.chequeStatus !== 'DEPOSITED') {
        throw new BusinessRuleException('CHEQUE_NOT_PENDING', 'Only cheques in hand or deposited can be cleared');
      }
      const on = toBusinessDate(date ?? new Date());
      if (on < p.paymentDate) throw new BadRequestException({ code: 'CLEARED_BEFORE_RECEIVED', message: 'Clearance date cannot be before the cheque was received' });
      // A post-dated cheque cannot be presented, so cannot clear, before the date written on it
      if (p.chequeDate && on < p.chequeDate) {
        throw new BusinessRuleException('POST_DATED_CHEQUE', `This is a post-dated cheque and cannot clear before ${isoDate(p.chequeDate)}`);
      }
      await this.journal.post(tx, ctx, {
        date: on, sourceType: 'CHEQUE_CLEARANCE', sourceId: id, narration: `Cheque ${p.reference} cleared (${p.number})`,
        lines: [{ account: 'BANK', debit: p.amount }, { account: 'CHEQUES_IN_HAND', credit: p.amount }],
      });
      await tx.payment.update({ where: { id }, data: { chequeStatus: 'CLEARED', clearedOn: on } });
      await this.audit.record(tx, ctx, { action: 'cheque.cleared', entityType: 'payment', entityId: id, after: { clearedOn: on } });
      return this.view(tx, ctx.tenantId, id);
    });
  }

  private async lockCheque(tx: Tx, ctx: RequestContext, id: string) {
    const p = await this.allocation.lockPayment(tx, ctx.tenantId, id);
    if (!p) throw new NotFoundException('Payment not found');
    if (p.method !== 'CHEQUE') throw new BadRequestException({ code: 'NOT_A_CHEQUE', message: 'This payment is not a cheque' });
    if (p.status !== 'RECORDED') throw new BusinessRuleException('PAYMENT_REVERSED', 'This payment has been reversed');
    return p;
  }

  get(tenantId: string, id: string) { return this.view(this.prisma, tenantId, id); }

  async list(tenantId: string, q: z.infer<typeof paymentListQuery>) {
    const where: Prisma.PaymentWhereInput = {
      tenantId, customerId: q.customerId, method: q.method, chequeStatus: q.chequeStatus,
      ...(q.chequeStatus === 'IN_HAND' || q.chequeStatus === 'DEPOSITED' ? { status: 'RECORDED' as const } : {}),
      paymentDate: { gte: q.from ? toBusinessDate(q.from) : undefined, lte: q.to ? toBusinessDate(q.to) : undefined },
      ...(q.search ? { OR: [{ number: { contains: q.search, mode: 'insensitive' } }, { reference: { contains: q.search, mode: 'insensitive' } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.payment.findMany({ where, include: paymentInclude, orderBy: [{ paymentDate: 'desc' }, { createdAt: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.payment.count({ where }),
    ]);
    const cs = await this.prisma.customer.findMany({ where: { tenantId, id: { in: [...new Set(rows.map((r) => r.customerId))] } }, select: { id: true, name: true } });
    const names = new Map(cs.map((c) => [c.id, c.name]));
    return { items: rows.map((r) => paymentView(r, names.get(r.customerId) ?? '')), page: q.page, pageSize: q.pageSize, total };
  }
}
