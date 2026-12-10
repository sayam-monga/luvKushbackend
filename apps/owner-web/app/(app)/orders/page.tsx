'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { OrderTable } from '@/components/order-table';
import { Button, Card, EmptyState, ErrorState, Input, LinkButton, Loading, PageHeader, Pagination, Tabs } from '@/components/ui';
import { ordersApi } from '@/lib/api/endpoints';
import { useAuth } from '@/lib/auth';
import { useDebounce } from '@/lib/use-debounce';

// 50 rows: a busy day's queue fits on one page
const PAGE_SIZE = 50;
// Same reasoning as the order page poll: progress counts change without a socket event
const QUEUE_POLL_MS = 15_000;

type Tab = 'pack' | 'ready' | 'billed' | 'all';
const TAB_STATUSES: Record<Tab, string | undefined> = {
  pack: 'PENDING,PICKING',
  ready: 'READY',
  billed: 'INVOICED',
  all: undefined,
};
const EMPTY: Record<Tab, string> = {
  pack: 'Nothing waiting to be packed.',
  ready: 'No packed orders waiting for a bill.',
  billed: 'No billed orders yet.',
  all: 'No orders yet.',
};

function useCount(statuses: string) {
  // pageSize 1: only the total is needed for the tab badge
  return useQuery({ queryKey: ['orders', 'count', statuses], queryFn: () => ordersApi.list({ statuses, pageSize: 1 }) }).data?.total;
}

function OrdersList() {
  const params = useSearchParams();
  const router = useRouter();
  const { can } = useAuth();
  const t = params.get('tab') as Tab | null;
  const tab: Tab = t && t in TAB_STATUSES ? t : 'pack';
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const s = useDebounce(search.trim());
  const statuses = TAB_STATUSES[tab];
  const q = useQuery({
    queryKey: ['orders', 'list', tab, s, page],
    queryFn: () => ordersApi.list({ statuses, search: s || undefined, page, pageSize: PAGE_SIZE }),
    placeholderData: keepPreviousData,
    // Packing progress has no live event (see order detail), so the queue refreshes itself
    refetchInterval: tab === 'pack' ? QUEUE_POLL_MS : false,
  });
  const packCount = useCount('PENDING,PICKING');
  const readyCount = useCount('READY');
  const setTab = (v: Tab) => { setPage(1); router.replace(`/orders?tab=${v}`, { scroll: false }); };
  const newOrder = can('order.create') && <LinkButton href="/orders/new" variant="primary">New order</LinkButton>;

  return (
    <div>
      <PageHeader title="Orders" actions={newOrder} />
      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'pack', label: 'To pack', count: packCount },
          { value: 'ready', label: 'Ready', count: readyCount },
          { value: 'billed', label: 'Billed' },
          { value: 'all', label: 'All' },
        ]}
      />
      <Card>
        <div className="border-b border-zinc-200 p-3">
          <Input
            placeholder="Search order no. or customer"
            aria-label="Search orders"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className="max-w-md"
          />
        </div>
        {q.isLoading ? <Loading /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data!.items.length ? (
          <EmptyState
            title={s ? 'No orders match your search.' : EMPTY[tab]}
            action={s ? <Button size="sm" onClick={() => setSearch('')}>Clear search</Button> : undefined}
          />
        ) : (
          <>
            <OrderTable items={q.data!.items} />
            <Pagination page={page} pageSize={PAGE_SIZE} total={q.data!.total} onPage={setPage} />
          </>
        )}
      </Card>
    </div>
  );
}

export default function OrdersPage() {
  return (
    <Suspense fallback={<Loading />}>
      <OrdersList />
    </Suspense>
  );
}
