import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { RequestContext } from '../common/context';
import { dec } from '../common/decimal';
import { BusinessRuleException } from '../common/errors';
import { Tx } from '../prisma/prisma.service';

type Dec = Prisma.Decimal;

/**
 * Matches payments to invoices. Invoice and payment rows are locked (FOR UPDATE,
 * in id order) so concurrent payments can never over-pay a bill or over-spend a payment.
 */
@Injectable()
export class AllocationService {
  async lockPayment(tx: Tx, tenantId: string, paymentId: string) {
    await tx.$queryRaw`SELECT id FROM payments WHERE id = ${paymentId}::uuid AND tenant_id = ${tenantId}::uuid FOR UPDATE`;
    const p = await tx.payment.findFirst({ where: { tenantId, id: paymentId }, include: { allocations: { where: { releasedAt: null } } } });
    return p;
  }

  unallocated(p: { amount: Dec; allocations: { amount: Dec }[] }) {
    return p.amount.sub(p.allocations.reduce((s, a) => s.add(a.amount), dec(0)));
  }

  private async lockInvoices(tx: Tx, tenantId: string, ids: string[]) {
    if (!ids.length) return;
    const sorted = [...new Set(ids)].sort();
    await tx.$queryRaw`SELECT id FROM invoices WHERE tenant_id = ${tenantId}::uuid AND id IN (${Prisma.join(sorted.map((id) => Prisma.sql`${id}::uuid`))}) ORDER BY id FOR UPDATE`;
  }

  /**
   * Allocates up to `available` from a payment. Explicit allocations are validated;
   * otherwise the oldest unpaid bills (by due date) are paid first.
   */
  async allocate(tx: Tx, ctx: RequestContext, payment: { id: string; customerId: string }, available: Dec, explicit?: { invoiceId: string; amount: string }[]) {
    const made: { invoiceId: string; amount: Dec }[] = [];
    if (explicit?.length) {
      const total = explicit.reduce((s, a) => s.add(dec(a.amount)), dec(0));
      if (total.greaterThan(available)) {
        throw new BusinessRuleException('ALLOCATION_EXCEEDS_PAYMENT', 'Allocated amounts exceed the payment amount available', { available: available.toFixed(4), requested: total.toFixed(4) });
      }
      await this.lockInvoices(tx, ctx.tenantId, explicit.map((a) => a.invoiceId));
      for (const a of explicit) {
        const inv = await tx.invoice.findFirst({ where: { tenantId: ctx.tenantId, id: a.invoiceId } });
        if (!inv || inv.customerId !== payment.customerId) throw new BusinessRuleException('INVOICE_NOT_FOUND', 'Invoice not found for this customer');
        if (inv.status !== 'POSTED') throw new BusinessRuleException('INVOICE_NOT_POSTED', `Invoice ${inv.number ?? '(draft)'} is not posted`);
        const due = inv.grandTotal.sub(inv.amountPaid);
        if (dec(a.amount).greaterThan(due)) {
          throw new BusinessRuleException('ALLOCATION_EXCEEDS_DUE', `Invoice ${inv.number} has only ${due.toFixed(2)} due`, { invoiceId: inv.id, balanceDue: due.toFixed(4) });
        }
        made.push({ invoiceId: inv.id, amount: dec(a.amount) });
        await tx.invoice.update({ where: { id: inv.id }, data: { amountPaid: inv.amountPaid.add(dec(a.amount)) } });
      }
    } else {
      let remaining = available;
      const open = await tx.invoice.findMany({
        where: { tenantId: ctx.tenantId, customerId: payment.customerId, status: 'POSTED' },
        orderBy: [{ dueDate: 'asc' }, { invoiceDate: 'asc' }, { number: 'asc' }],
        select: { id: true },
      });
      await this.lockInvoices(tx, ctx.tenantId, open.map((o) => o.id));
      for (const { id } of open) {
        if (!remaining.greaterThan(0)) break;
        const inv = await tx.invoice.findUniqueOrThrow({ where: { id } });
        const due = inv.grandTotal.sub(inv.amountPaid);
        if (!due.greaterThan(0)) continue;
        const amt = Prisma.Decimal.min(due, remaining);
        made.push({ invoiceId: id, amount: amt });
        await tx.invoice.update({ where: { id }, data: { amountPaid: inv.amountPaid.add(amt) } });
        remaining = remaining.sub(amt);
      }
    }
    if (made.length) {
      await tx.paymentAllocation.createMany({ data: made.map((m) => ({ tenantId: ctx.tenantId, paymentId: payment.id, invoiceId: m.invoiceId, amount: m.amount })) });
    }
    return made;
  }

  /** Applies a customer's unused advances/payments to their open bills, oldest payment first. */
  async applyAdvances(tx: Tx, ctx: RequestContext, customerId: string) {
    const payments = await tx.payment.findMany({
      where: { tenantId: ctx.tenantId, customerId, status: 'RECORDED' },
      orderBy: [{ paymentDate: 'asc' }, { createdAt: 'asc' }], select: { id: true },
    });
    for (const { id } of payments) {
      const p = await this.lockPayment(tx, ctx.tenantId, id);
      if (!p) continue;
      const free = this.unallocated(p);
      if (!free.greaterThan(0)) continue;
      const made = await this.allocate(tx, ctx, p, free);
      if (!made.length) break; // no open bills left
    }
  }

  /** Undoes every live allocation on an invoice (invoice cancelled): money returns to the payments as advance. */
  async releaseForInvoice(tx: Tx, tenantId: string, invoiceId: string) {
    const now = new Date();
    await tx.paymentAllocation.updateMany({ where: { tenantId, invoiceId, releasedAt: null }, data: { releasedAt: now } });
    await tx.invoice.update({ where: { id: invoiceId }, data: { amountPaid: 0 } });
  }

  /** Undoes a payment's allocations (payment reversed / cheque bounced): bills become due again. */
  async releaseForPayment(tx: Tx, tenantId: string, paymentId: string) {
    const allocs = await tx.paymentAllocation.findMany({ where: { tenantId, paymentId, releasedAt: null } });
    await this.lockInvoices(tx, tenantId, allocs.map((a) => a.invoiceId));
    for (const a of allocs) {
      const inv = await tx.invoice.findUniqueOrThrow({ where: { id: a.invoiceId } });
      await tx.invoice.update({ where: { id: a.invoiceId }, data: { amountPaid: inv.amountPaid.sub(a.amount) } });
    }
    await tx.paymentAllocation.updateMany({ where: { tenantId, paymentId, releasedAt: null }, data: { releasedAt: new Date() } });
    return allocs.length;
  }
}
