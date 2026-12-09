'use client';

import type { Payment } from '@wholesaleos/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { PaymentTable } from '@/components/billing-tables';
import { Button, Card, EmptyState, ErrorState, Field, Input, LinkButton, Loading, PageHeader, Pagination, Select } from '@/components/ui';
import { paymentsApi } from '@/lib/api/endpoints';
import { useAuth } from '@/lib/auth';
import { METHOD_LABELS } from '@/lib/format';
import { useDebounce } from '@/lib/use-debounce';

// 50 dense rows per page: a day's collections usually fit on one screen
const PAGE_SIZE = 50;

export default function PaymentsPage() {
  const { can } = useAuth();
  const [search, setSearch] = useState('');
  const [method, setMethod] = useState<Payment['method'] | ''>('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const s = useDebounce(search.trim());
  const filters = { search: s || undefined, method: method || undefined, from: from || undefined, to: to || undefined };
  const q = useQuery({
    queryKey: ['payments', 'list', filters, page],
    queryFn: () => paymentsApi.list({ ...filters, page, pageSize: PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });
  const filtered = !!(s || method || from || to);

  return (
    <div>
      <PageHeader
        title="Payments"
        actions={
          <>
            <LinkButton href="/payments/cheques">Cheques in hand</LinkButton>
            {can('payment.create') && <LinkButton href="/payments/new" variant="primary">Record payment</LinkButton>}
          </>
        }
      />
      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b border-zinc-200 p-3">
          <Field label="Search" className="min-w-[14rem] flex-1">
            <Input placeholder="Receipt no., customer, cheque no." value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
          </Field>
          <Field label="Method">
            <Select value={method} onChange={(e) => { setMethod(e.target.value as Payment['method'] | ''); setPage(1); }}>
              <option value="">All</option>
              {Object.entries(METHOD_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          <Field label="From"><Input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} /></Field>
          <Field label="To"><Input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} /></Field>
          {filtered && <Button variant="ghost" onClick={() => { setSearch(''); setMethod(''); setFrom(''); setTo(''); setPage(1); }}>Clear</Button>}
        </div>
        {q.isLoading ? <Loading /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data!.items.length ? (
          <EmptyState
            title={filtered ? 'No payments match these filters' : 'No payments recorded yet'}
            action={!filtered && can('payment.create') ? <LinkButton href="/payments/new" variant="primary" size="sm">Record payment</LinkButton> : undefined}
          />
        ) : (
          <>
            <PaymentTable items={q.data!.items} />
            <Pagination page={page} pageSize={PAGE_SIZE} total={q.data!.total} onPage={setPage} />
          </>
        )}
      </Card>
    </div>
  );
}
