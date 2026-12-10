import type { Invoice, Payment } from '@wholesaleos/contracts';
import { Badge, type Tone } from './ui';

const invoiceTone: Record<Invoice['status'], Tone> = { DRAFT: 'gray', POSTED: 'accent', CANCELLED: 'red' };
const invoiceLabel: Record<Invoice['status'], string> = { DRAFT: 'Draft', POSTED: 'Posted', CANCELLED: 'Cancelled' };
const payTone: Record<Invoice['paymentStatus'], Tone> = { UNPAID: 'amber', PARTIAL: 'accent', PAID: 'green' };
const payLabel: Record<Invoice['paymentStatus'], string> = { UNPAID: 'Unpaid', PARTIAL: 'Part paid', PAID: 'Paid' };

export function InvoiceStatusBadge({ status }: { status: Invoice['status'] }) {
  return <Badge tone={invoiceTone[status] ?? 'gray'}>{invoiceLabel[status] ?? status}</Badge>;
}

export function PaymentStatusBadge({ status, daysOverdue }: { status: Invoice['paymentStatus']; daysOverdue?: number }) {
  if (status !== 'PAID' && daysOverdue && daysOverdue > 0) return <Badge tone="red">{`Overdue ${daysOverdue}d`}</Badge>;
  return <Badge tone={payTone[status] ?? 'gray'}>{payLabel[status] ?? status}</Badge>;
}

/** The one badge a list row needs: draft/cancelled, or the payment progress of a posted bill. */
export function BillBadge({ status, paymentStatus, daysOverdue }: { status: Invoice['status']; paymentStatus: Invoice['paymentStatus']; daysOverdue?: number }) {
  return status === 'POSTED' ? <PaymentStatusBadge status={paymentStatus} daysOverdue={daysOverdue} /> : <InvoiceStatusBadge status={status} />;
}

const receiptTone: Record<Payment['status'], Tone> = { RECORDED: 'green', REVERSED: 'gray', BOUNCED: 'red' };
const receiptLabel: Record<Payment['status'], string> = { RECORDED: 'Recorded', REVERSED: 'Reversed', BOUNCED: 'Bounced' };
const chequeTone: Record<string, Tone> = { IN_HAND: 'amber', DEPOSITED: 'accent', CLEARED: 'green', BOUNCED: 'red' };
const chequeLabel: Record<string, string> = { IN_HAND: 'In hand', DEPOSITED: 'Deposited', CLEARED: 'Cleared', BOUNCED: 'Bounced' };

export function ChequeStatusBadge({ status }: { status: string | null | undefined }) {
  if (!status) return null;
  return <Badge tone={chequeTone[status] ?? 'gray'}>{chequeLabel[status] ?? status}</Badge>;
}

/** Reversed/bounced first, then the cheque's progress, else plain "Recorded". */
export function PaymentStateBadge({ p }: { p: Pick<Payment, 'status' | 'chequeStatus'> }) {
  if (p.status !== 'RECORDED') return <Badge tone={receiptTone[p.status] ?? 'gray'}>{receiptLabel[p.status] ?? p.status}</Badge>;
  if (p.chequeStatus) return <ChequeStatusBadge status={p.chequeStatus} />;
  return <Badge tone="green">Recorded</Badge>;
}
