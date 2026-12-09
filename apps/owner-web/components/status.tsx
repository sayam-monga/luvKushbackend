'use client';

import type { Invoice, Payment } from '@wholesaleos/contracts';
import { Badge, type BadgeTone } from './ui';

const invoiceTone: Record<Invoice['status'], BadgeTone> = { DRAFT: 'gray', POSTED: 'blue', CANCELLED: 'red' };
const invoiceLabel: Record<Invoice['status'], string> = { DRAFT: 'Draft', POSTED: 'Posted', CANCELLED: 'Cancelled' };
const payTone: Record<Invoice['paymentStatus'], BadgeTone> = { UNPAID: 'amber', PARTIAL: 'blue', PAID: 'green' };
const payLabel: Record<Invoice['paymentStatus'], string> = { UNPAID: 'Unpaid', PARTIAL: 'Part paid', PAID: 'Paid' };

export function InvoiceStatusBadge({ status }: { status: Invoice['status'] }) {
  return <Badge tone={invoiceTone[status] ?? 'gray'}>{invoiceLabel[status] ?? status}</Badge>;
}

export function PaymentStatusBadge({ status, daysOverdue }: { status: Invoice['paymentStatus']; daysOverdue?: number }) {
  if (status !== 'PAID' && daysOverdue && daysOverdue > 0) return <Badge tone="red">Overdue {daysOverdue}d</Badge>;
  return <Badge tone={payTone[status] ?? 'gray'}>{payLabel[status] ?? status}</Badge>;
}

const receiptTone: Record<Payment['status'], BadgeTone> = { RECORDED: 'green', REVERSED: 'gray', BOUNCED: 'red' };
const receiptLabel: Record<Payment['status'], string> = { RECORDED: 'Recorded', REVERSED: 'Reversed', BOUNCED: 'Bounced' };

export function ReceiptStatusBadge({ status }: { status: Payment['status'] }) {
  return <Badge tone={receiptTone[status] ?? 'gray'}>{receiptLabel[status] ?? status}</Badge>;
}

const chequeTone: Record<string, BadgeTone> = { IN_HAND: 'amber', DEPOSITED: 'blue', CLEARED: 'green', BOUNCED: 'red' };
const chequeLabel: Record<string, string> = { IN_HAND: 'In hand', DEPOSITED: 'Deposited', CLEARED: 'Cleared', BOUNCED: 'Bounced' };

export function ChequeStatusBadge({ status }: { status: string | null | undefined }) {
  if (!status) return null;
  return <Badge tone={chequeTone[status] ?? 'gray'}>{chequeLabel[status] ?? status}</Badge>;
}

/** One badge that says what matters: reversed/bounced first, then the cheque's progress. */
export function PaymentStateBadge({ p }: { p: Pick<Payment, 'status' | 'chequeStatus'> }) {
  if (p.status !== 'RECORDED') return <ReceiptStatusBadge status={p.status} />;
  if (p.chequeStatus) return <ChequeStatusBadge status={p.chequeStatus} />;
  return <ReceiptStatusBadge status={p.status} />;
}
