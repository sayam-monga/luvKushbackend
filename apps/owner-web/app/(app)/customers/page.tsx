'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { BalanceText } from '@/components/balance';
import { CustomerForm } from '@/components/customer-form';
import { Badge, Button, Card, Dialog, EmptyState, ErrorState, Input, Loading, Money, PageHeader, Pagination, table } from '@/components/ui';
import { customersApi, reportsApi } from '@/lib/api/endpoints';
import { useAuth, useFeatures } from '@/lib/auth';
import { useDebounce } from '@/lib/use-debounce';

// 50 rows fits a laptop screen of dense rows without excessive scrolling
const PAGE_SIZE = 50;

function CustomersList() {
  const router = useRouter();
  const params = useSearchParams();
  const { can } = useAuth();
  const { gst } = useFeatures();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(params.get('new') === '1');
  const s = useDebounce(search.trim());

  const q = useQuery({
    queryKey: ['customers', 'list', s, page],
    queryFn: () => customersApi.list({ search: s || undefined, page, pageSize: PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });
  // One report call gives every customer's balance; cheaper than a ledger call per row
  const balances = useQuery({ queryKey: ['outstanding-report'], queryFn: reportsApi.outstanding, enabled: can('report.read') });
  const balanceOf = (id: string) => balances.data?.find((r) => r.customerId === id);

  return (
    <div>
      <PageHeader
        title="Customers"
        actions={can('customer.create') && <Button variant="primary" onClick={() => setCreating(true)}>New customer</Button>}
      />
      <Card>
        <div className="border-b border-zinc-200 p-3">
          <Input
            placeholder={gst ? 'Search by name, code, phone or GSTIN' : 'Search by name, code or phone'}
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className="max-w-md"
            autoFocus
            aria-label="Search customers"
          />
        </div>
        {q.isLoading ? (
          <Loading />
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        ) : !q.data?.items.length ? (
          <EmptyState
            title={s ? 'No customers match your search' : 'No customers yet'}
            body={s ? undefined : 'Add your first customer to start billing.'}
            action={!s && can('customer.create') ? <Button variant="primary" size="sm" onClick={() => setCreating(true)}>New customer</Button> : undefined}
          />
        ) : (
          <>
            <div className={table.wrap}>
              <table className={table.table}>
                <thead className={table.thead}>
                  <tr>
                    <th className={table.th}>Customer</th>
                    <th className={table.th}>Phone</th>
                    {gst && <th className={table.th}>GSTIN</th>}
                    <th className={table.th}>Category</th>
                    <th className={table.thNum}>Terms</th>
                    {balances.data && <th className={table.thNum}>Balance</th>}
                  </tr>
                </thead>
                <tbody>
                  {q.data.items.map((c) => (
                    <tr key={c.id} className={table.trLink} onClick={() => router.push(`/customers/${c.id}`)}>
                      <td className={table.td}>
                        <div className="font-medium text-zinc-900">{c.name}</div>
                        <div className="text-xs text-zinc-500">{c.code}{!c.isActive && <> <Badge>Inactive</Badge></>}</div>
                      </td>
                      <td className={table.td}>{c.phone ?? <span className="text-zinc-400">Not set</span>}</td>
                      {gst && <td className={`${table.td} font-mono text-xs`}>{c.gstin ?? <span className="font-sans text-zinc-400">Unregistered</span>}</td>}
                      <td className={table.td}>{c.category?.name ?? ''}</td>
                      <td className={table.tdNum}>{c.paymentTermsDays != null ? `${c.paymentTermsDays} days` : ''}</td>
                      {balances.data && (
                        <td className={table.tdNum}>
                          <BalanceText balance={balanceOf(c.id)?.balance ?? '0'} compact />
                          {Number(balanceOf(c.id)?.overdueAmount ?? 0) > 0 && (
                            <div className="text-xs text-red-600">overdue <Money value={balanceOf(c.id)!.overdueAmount} /></div>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={page} pageSize={PAGE_SIZE} total={q.data.total} onPage={setPage} />
          </>
        )}
      </Card>

      <Dialog open={creating} onClose={() => setCreating(false)} title="New customer" width="max-w-2xl">
        <CustomerForm onCancel={() => setCreating(false)} onSaved={(c) => router.push(`/customers/${c.id}`)} />
      </Dialog>
    </div>
  );
}

export default function CustomersPage() {
  return (
    <Suspense fallback={<Loading />}>
      <CustomersList />
    </Suspense>
  );
}
