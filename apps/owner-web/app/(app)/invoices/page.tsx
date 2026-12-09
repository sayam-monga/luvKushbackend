'use client';

import type { Invoice } from '@wholesaleos/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { InvoiceTable } from '@/components/billing-tables';
import { Button, Card, EmptyState, ErrorState, Field, Input, LinkButton, Loading, PageHeader, Pagination, Select } from '@/components/ui';
import { invoicesApi } from '@/lib/api/endpoints';
import { useAuth } from '@/lib/auth';
import { useDebounce } from '@/lib/use-debounce';

// 50 dense rows per page keeps scrolling short without slow responses
const PAGE_SIZE = 50;

function InvoicesList() {
  const params = useSearchParams();
  const { can } = useAuth();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<Invoice['status'] | ''>('');
  const [paymentStatus, setPaymentStatus] = useState<Invoice['paymentStatus'] | ''>('');
  const [overdueOnly, setOverdueOnly] = useState(params.get('overdueOnly') === '1');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const s = useDebounce(search.trim());
  const filters = {
    search: s || undefined, status: status || undefined, paymentStatus: paymentStatus || undefined,
    overdueOnly: overdueOnly || undefined, from: from || undefined, to: to || undefined,
  };
  const filtered = Object.values(filters).some(Boolean);
  const q = useQuery({
    queryKey: ['invoices', 'list', filters, page],
    queryFn: () => invoicesApi.list({ ...filters, page, pageSize: PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });
  const reset = () => { setSearch(''); setStatus(''); setPaymentStatus(''); setOverdueOnly(false); setFrom(''); setTo(''); setPage(1); };
  const on = <T,>(fn: (v: T) => void) => (v: T) => { fn(v); setPage(1); };

  return (
    <div>
      <PageHeader title="Bills" actions={can('invoice.create') && <LinkButton href="/invoices/new" variant="primary">New bill</LinkButton>} />
      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b border-zinc-200 p-3">
          <Field label="Search" className="min-w-[14rem] flex-1">
            <Input placeholder="Bill no. or customer" value={search} onChange={(e) => on(setSearch)(e.target.value)} />
          </Field>
          <Field label="Status">
            <Select value={status} onChange={(e) => on(setStatus)(e.target.value as Invoice['status'] | '')}>
              <option value="">All</option>
              <option value="DRAFT">Draft</option>
              <option value="POSTED">Posted</option>
              <option value="CANCELLED">Cancelled</option>
            </Select>
          </Field>
          <Field label="Payment">
            <Select value={paymentStatus} onChange={(e) => on(setPaymentStatus)(e.target.value as Invoice['paymentStatus'] | '')}>
              <option value="">All</option>
              <option value="UNPAID">Unpaid</option>
              <option value="PARTIAL">Part paid</option>
              <option value="PAID">Paid</option>
            </Select>
          </Field>
          <Field label="From"><Input type="date" value={from} onChange={(e) => on(setFrom)(e.target.value)} /></Field>
          <Field label="To"><Input type="date" value={to} onChange={(e) => on(setTo)(e.target.value)} /></Field>
          <label className="flex h-9 items-center gap-2 text-[13px] text-zinc-700">
            <input type="checkbox" checked={overdueOnly} onChange={(e) => on(setOverdueOnly)(e.target.checked)} className="h-4 w-4 accent-brand-600" />
            Overdue only
          </label>
          {filtered && <Button variant="ghost" onClick={reset}>Clear</Button>}
        </div>
        {q.isLoading ? <Loading /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data!.items.length ? (
          <EmptyState
            title={filtered ? 'No bills match these filters.' : 'No bills yet.'}
            action={filtered ? <Button size="sm" onClick={reset}>Clear filters</Button> : can('invoice.create') ? <LinkButton href="/invoices/new" variant="primary" size="sm">New bill</LinkButton> : undefined}
          />
        ) : (
          <>
            <InvoiceTable items={q.data!.items} />
            <Pagination page={page} pageSize={PAGE_SIZE} total={q.data!.total} onPage={setPage} />
          </>
        )}
      </Card>
    </div>
  );
}

export default function InvoicesPage() {
  return (
    <Suspense fallback={<Loading />}>
      <InvoicesList />
    </Suspense>
  );
}
