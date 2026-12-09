'use client';

import { useQueries } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { PaymentActions } from '@/components/payment-actions';
import { ChequeStatusBadge } from '@/components/status';
import { Badge, Card, EmptyState, ErrorState, Loading, Money, PageHeader, table } from '@/components/ui';
import { paymentsApi } from '@/lib/api/endpoints';
import { date, money, todayIso } from '@/lib/format';

// Max page size the API allows; a distributor rarely holds more than 100 uncleared cheques per status
const MAX_PAGE = 100;

export default function ChequesInHandPage() {
  const router = useRouter();
  const [inHand, deposited] = useQueries({
    queries: (['IN_HAND', 'DEPOSITED'] as const).map((cs) => ({
      queryKey: ['payments', 'cheques', cs],
      queryFn: () => paymentsApi.list({ chequeStatus: cs, pageSize: MAX_PAGE }),
    })),
  });
  const loading = inHand.isLoading || deposited.isLoading;
  const error = inHand.error ?? deposited.error;
  const rows = [...(inHand.data?.items ?? []), ...(deposited.data?.items ?? [])]
    .filter((p) => p.status === 'RECORDED')
    .sort((a, b) => (a.chequeDate ?? a.paymentDate).localeCompare(b.chequeDate ?? b.paymentDate));
  const total = rows.reduce((s, p) => s + Number(p.amount), 0); // display-only sum of server amounts
  const today = todayIso();

  return (
    <div>
      <PageHeader
        title="Cheques in hand"
        back={{ href: '/payments', label: 'Payments' }}
        subtitle={rows.length ? `${rows.length} cheque${rows.length === 1 ? '' : 's'} not yet cleared · ${money(total)}` : undefined}
      />
      <Card>
        {loading ? <Loading /> : error ? <ErrorState error={error} onRetry={() => { inHand.refetch(); deposited.refetch(); }} /> : rows.length === 0 ? (
          <EmptyState title="No cheques waiting" body="Cheques you record appear here until they clear or bounce." />
        ) : (
          <div className={table.wrap}>
            <table className={table.table}>
              <thead className={table.thead}>
                <tr>
                  <th className={table.th}>Cheque date</th>
                  <th className={table.th}>Customer</th>
                  <th className={table.th}>Cheque no.</th>
                  <th className={table.th}>Bank</th>
                  <th className={table.th}>Status</th>
                  <th className={table.thNum}>Amount</th>
                  <th className={table.th}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => {
                  const postDated = !!p.chequeDate && p.chequeDate.slice(0, 10) > today;
                  return (
                    <tr key={p.id} className={table.trLink} onClick={() => router.push(`/payments/${p.id}`)}>
                      <td className={`${table.td} whitespace-nowrap`}>
                        {date(p.chequeDate ?? p.paymentDate)} {postDated && <Badge tone="amber">Post-dated</Badge>}
                      </td>
                      <td className={table.td}>{p.customerName}</td>
                      <td className={`${table.td} font-mono text-xs`}>{p.reference}</td>
                      <td className={table.td}>{p.bankName}</td>
                      <td className={table.td}>
                        <ChequeStatusBadge status={p.chequeStatus} />
                        {p.depositedOn && <div className="text-[11px] text-zinc-500">on {date(p.depositedOn)}</div>}
                      </td>
                      <td className={`${table.tdNum} font-medium`}><Money value={p.amount} /></td>
                      <td className={table.td}><PaymentActions payment={p} compact /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
