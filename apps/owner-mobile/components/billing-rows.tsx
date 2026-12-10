import type { InvoiceSummary, Payment } from '@wholesaleos/contracts';
import { useRouter } from 'expo-router';
import { Row, Money, T } from './ui';
import { BillBadge, PaymentStateBadge } from './status';
import { date, METHOD_LABELS } from '../lib/format';
import { isOpeningBalanceNumber } from '../lib/money';
import { colors } from '../lib/theme';

export function InvoiceRow({ i, showCustomer = true, last }: { i: InvoiceSummary; showCustomer?: boolean; last?: boolean }) {
  const router = useRouter();
  const ob = isOpeningBalanceNumber(i.number);
  return (
    <Row
      title={showCustomer ? i.customerName : (ob ? 'Opening balance' : i.number ?? 'Draft bill')}
      subtitle={showCustomer ? `${i.number ?? 'Draft'} · ${date(i.invoiceDate)}` : `${date(i.invoiceDate)}${i.dueDate ? ` · Due ${date(i.dueDate)}` : ''}`}
      right={<Money value={i.grandTotal} weight="medium" />}
      rightSub={i.status === 'POSTED' && Number(i.balanceDue) > 0 ? <T v="caption" num color={colors.muted}>Due <Money value={i.balanceDue} v="caption" color={colors.muted} /></T> : undefined}
      badge={<BillBadge status={i.status} paymentStatus={i.paymentStatus} daysOverdue={i.daysOverdue} />}
      last={last}
      onPress={() => router.push(`/invoices/${i.id}`)}
    />
  );
}

export function PaymentRow({ p, showCustomer = true, last }: { p: Payment; showCustomer?: boolean; last?: boolean }) {
  const router = useRouter();
  return (
    <Row
      title={showCustomer ? p.customerName : p.number}
      subtitle={`${showCustomer ? `${p.number} · ` : ''}${date(p.paymentDate)} · ${METHOD_LABELS[p.method] ?? p.method}`}
      right={<Money value={p.amount} weight="medium" />}
      badge={p.status !== 'RECORDED' || (p.chequeStatus && p.chequeStatus !== 'CLEARED') ? <PaymentStateBadge p={p} /> : undefined}
      last={last}
      onPress={() => router.push(`/payments/${p.id}`)}
    />
  );
}
