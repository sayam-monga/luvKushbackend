import { Prisma } from '@prisma/client';
import type { Invoice, InvoiceSummary, Payment } from '@wholesaleos/contracts';
import { daysBetween, isoDate, today } from '../common/dates';
import { dec } from '../common/decimal';

export const invoiceInclude = {
  items: { orderBy: { lineNo: 'asc' } },
  allocations: { where: { releasedAt: null }, include: { payment: true }, orderBy: { createdAt: 'asc' } },
} satisfies Prisma.InvoiceInclude;
export type FullInvoice = Prisma.InvoiceGetPayload<{ include: typeof invoiceInclude }>;

export interface Parties {
  seller: Invoice['seller'];
  customer: Invoice['customer'];
}

const f = (v: Prisma.Decimal) => v.toFixed(4);

export function paymentStatusOf(grand: Prisma.Decimal, paid: Prisma.Decimal): Invoice['paymentStatus'] {
  if (paid.isZero() && !grand.isZero()) return 'UNPAID';
  return paid.greaterThanOrEqualTo(grand) ? 'PAID' : 'PARTIAL';
}

export function daysOverdue(inv: { status: string; dueDate: Date; grandTotal: Prisma.Decimal; amountPaid: Prisma.Decimal }) {
  if (inv.status !== 'POSTED' || inv.amountPaid.greaterThanOrEqualTo(inv.grandTotal)) return 0;
  return Math.max(0, daysBetween(inv.dueDate, today()));
}

export function invoiceView(inv: FullInvoice): Invoice {
  const parties = inv.parties as unknown as Parties;
  return {
    id: inv.id, number: inv.number, orderId: inv.orderId, status: inv.status, paymentStatus: paymentStatusOf(inv.grandTotal, inv.amountPaid),
    customerId: inv.customerId, customer: parties.customer, seller: parties.seller,
    invoiceDate: isoDate(inv.invoiceDate), dueDate: isoDate(inv.dueDate), isInterState: inv.isInterState,
    items: inv.items.map((i) => ({
      id: i.id, productId: i.productId, sku: i.sku, description: i.description, hsnCode: i.hsnCode, unitId: i.unitId, unitCode: i.unitCode,
      quantity: f(i.quantity), unitPrice: f(i.unitPrice), discountPercent: f(i.discountPercent), taxRate: f(i.taxRate),
      taxableAmount: f(i.taxableAmount), cgst: f(i.cgst), sgst: f(i.sgst), igst: f(i.igst), lineTotal: f(i.lineTotal), priceSource: i.priceSource,
    })),
    subtotal: f(inv.subtotal), discountTotal: f(inv.discountTotal), taxableTotal: f(inv.taxableTotal),
    cgstTotal: f(inv.cgstTotal), sgstTotal: f(inv.sgstTotal), igstTotal: f(inv.igstTotal), roundOff: f(inv.roundOff),
    grandTotal: f(inv.grandTotal), amountPaid: f(inv.amountPaid), balanceDue: f(inv.status === 'POSTED' ? inv.grandTotal.sub(inv.amountPaid) : dec(0)),
    notes: inv.notes, cancelReason: inv.cancelReason,
    postedAt: inv.postedAt?.toISOString() ?? null, cancelledAt: inv.cancelledAt?.toISOString() ?? null, version: inv.version,
    warnings: (inv.warnings as Invoice['warnings'] | null) ?? [],
    payments: inv.allocations.map((a) => ({ paymentId: a.paymentId, number: a.payment.number, date: isoDate(a.payment.paymentDate), method: a.payment.method, amount: f(a.amount) })),
  };
}

export function invoiceSummary(inv: Prisma.InvoiceGetPayload<object>, customerName: string): InvoiceSummary {
  return {
    id: inv.id, number: inv.number, status: inv.status, paymentStatus: paymentStatusOf(inv.grandTotal, inv.amountPaid),
    customerId: inv.customerId, customerName, invoiceDate: isoDate(inv.invoiceDate), dueDate: isoDate(inv.dueDate),
    grandTotal: f(inv.grandTotal), amountPaid: f(inv.amountPaid),
    balanceDue: f(inv.status === 'POSTED' ? inv.grandTotal.sub(inv.amountPaid) : dec(0)), daysOverdue: daysOverdue(inv),
  };
}

export const paymentInclude = {
  allocations: { where: { releasedAt: null }, include: { invoice: { select: { number: true } } }, orderBy: { createdAt: 'asc' } },
} satisfies Prisma.PaymentInclude;
export type FullPayment = Prisma.PaymentGetPayload<{ include: typeof paymentInclude }>;

export function paymentView(p: FullPayment, customerName: string): Payment {
  const allocated = p.allocations.reduce((s, a) => s.add(a.amount), dec(0));
  const active = p.status === 'RECORDED';
  return {
    id: p.id, number: p.number, customerId: p.customerId, customerName, paymentDate: isoDate(p.paymentDate), method: p.method,
    amount: f(p.amount), allocatedAmount: f(allocated), unallocatedAmount: f(active ? p.amount.sub(allocated) : dec(0)),
    reference: p.reference, bankName: p.bankName, chequeDate: p.chequeDate ? isoDate(p.chequeDate) : null, notes: p.notes,
    status: p.status, reversalReason: p.reversalReason, chequeStatus: p.chequeStatus,
    depositedOn: p.depositedOn ? isoDate(p.depositedOn) : null, clearedOn: p.clearedOn ? isoDate(p.clearedOn) : null,
    allocations: p.allocations.map((a) => ({ invoiceId: a.invoiceId, invoiceNumber: a.invoice.number ?? '', amount: f(a.amount) })),
    createdAt: p.createdAt.toISOString(),
  };
}
