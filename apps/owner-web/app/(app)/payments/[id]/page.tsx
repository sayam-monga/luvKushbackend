'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { invalidatePayments, PaymentActions } from '@/components/payment-actions';
import { PaymentStateBadge } from '@/components/status';
import { Alert, Button, Card, CardHeader, ErrorAlert, ErrorState, Loading, Money, PageHeader, table } from '@/components/ui';
import { paymentsApi } from '@/lib/api/endpoints';
import { useAuth } from '@/lib/auth';
import { amountInWords, date, METHOD_LABELS, money, todayIso } from '@/lib/format';

export default function PaymentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const { can } = useAuth();
  const q = useQuery({ queryKey: ['payment', id], queryFn: () => paymentsApi.get(id) });
  const apply = useMutation({
    mutationFn: () => paymentsApi.allocate(id),
    onSuccess: (p) => { qc.setQueryData(['payment', id], p); invalidatePayments(qc); },
  });

  if (q.isLoading) return <Loading />;
  if (q.isError) return <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card>;
  const p = q.data!;
  const isCheque = p.method === 'CHEQUE';
  const advance = Number(p.unallocatedAmount);
  const postDated = !!p.chequeDate && p.chequeDate.slice(0, 10) > todayIso();

  return (
    <div className="max-w-3xl">
      <PageHeader
        back={{ href: '/payments', label: 'Payments' }}
        title={<span className="flex items-center gap-2">{p.number}{(p.status !== 'RECORDED' || p.chequeStatus) && <PaymentStateBadge p={p} />}</span>}
        subtitle={<Link href={`/customers/${p.customerId}`} className="hover:text-zinc-900 hover:underline">{p.customerName}</Link>}
        actions={<><Button onClick={() => window.print()}>Print</Button><PaymentActions payment={p} /></>}
      />
      {p.status !== 'RECORDED' && (
        <Alert tone="error" className="mb-4" title={p.status === 'BOUNCED' ? 'Cheque bounced' : 'Payment reversed'}>
          {p.reversalReason} The amount was added back to the customer&apos;s balance.
        </Alert>
      )}
      <Card className="print-area p-5">
        <div className="text-3xl font-semibold tabular-nums">{money(p.amount)}</div>
        <div className="text-xs text-zinc-500">{amountInWords(p.amount)}</div>
        <dl className="mt-4 grid grid-cols-[9rem_1fr] gap-y-1.5 text-sm">
          <dt className="text-zinc-500">Received on</dt><dd>{date(p.paymentDate)}</dd>
          <dt className="text-zinc-500">Method</dt><dd>{METHOD_LABELS[p.method] ?? p.method}</dd>
          {p.reference && <><dt className="text-zinc-500">{isCheque ? 'Cheque no.' : 'Reference'}</dt><dd>{p.reference}</dd></>}
          {p.bankName && <><dt className="text-zinc-500">Bank</dt><dd>{p.bankName}</dd></>}
          {p.chequeDate && <><dt className="text-zinc-500">Cheque date</dt><dd>{date(p.chequeDate)}{postDated && <span className="ml-2 text-amber-700">(post-dated)</span>}</dd></>}
          {p.depositedOn && <><dt className="text-zinc-500">Deposited on</dt><dd>{date(p.depositedOn)}</dd></>}
          {p.clearedOn && <><dt className="text-zinc-500">Cleared on</dt><dd>{date(p.clearedOn)}</dd></>}
          {p.notes && <><dt className="text-zinc-500">Note</dt><dd>{p.notes}</dd></>}
        </dl>
      </Card>

      <Card className="mt-4">
        <CardHeader title="Bills paid by this receipt" />
        {p.allocations.length ? (
          <table className={table.table}>
            <thead className={table.thead}><tr><th className={table.th}>Bill</th><th className={table.thNum}>Amount</th></tr></thead>
            <tbody>
              {p.allocations.map((a) => (
                <tr key={a.invoiceId} className={table.tr}>
                  <td className={table.td}><Link href={`/invoices/${a.invoiceId}`} className="text-zinc-900 underline-offset-2 hover:underline">{a.invoiceNumber}</Link></td>
                  <td className={table.tdNum}><Money value={a.amount} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <div className="px-4 py-3 text-sm text-zinc-500">Not applied to any bill.</div>}
        {advance > 0 && p.status === 'RECORDED' && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 px-4 py-3 text-sm">
            <span>Advance with us: <Money value={p.unallocatedAmount} className="font-semibold text-emerald-700" /></span>
            {can('payment.create') && (
              <Button size="sm" loading={apply.isPending} onClick={() => apply.mutate()}>Use advance for unpaid bills</Button>
            )}
          </div>
        )}
        {apply.isError && <div className="px-4 pb-3"><ErrorAlert error={apply.error} /></div>}
      </Card>
    </div>
  );
}
