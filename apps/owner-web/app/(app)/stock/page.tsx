'use client';

import type { StockRow } from '@wholesaleos/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { MovementsTable } from '@/components/movements-table';
import { StockAdjustDialog } from '@/components/stock-adjust';
import { Badge, Button, Card, EmptyState, ErrorState, Input, Loading, PageHeader, Pagination, Tabs, table } from '@/components/ui';
import { inventoryApi } from '@/lib/api/endpoints';
import { useAuth } from '@/lib/auth';
import { qty } from '@/lib/format';
import { useDebounce } from '@/lib/use-debounce';

// 50 rows per page for a dense stock sheet
const PAGE_SIZE = 50;

function StockList() {
  const params = useSearchParams();
  const { can } = useAuth();
  const [tab, setTab] = useState<'stock' | 'movements'>('stock');
  const [search, setSearch] = useState('');
  const [low, setLow] = useState(params.get('low') === '1');
  const [page, setPage] = useState(1);
  const [adjust, setAdjust] = useState<StockRow | null>(null);
  const s = useDebounce(search.trim());
  const q = useQuery({
    queryKey: ['stock', 'list', s, low, page],
    queryFn: () => inventoryApi.stock({ search: s || undefined, lowStockOnly: low || undefined, page, pageSize: PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });
  const names = new Map((q.data?.items ?? []).map((r) => [r.productId, r.productName]));

  return (
    <div>
      <PageHeader title="Stock" />
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'stock', label: 'Stock levels' }, { value: 'movements', label: 'Movements' }]} />
      {tab === 'movements' ? (
        <Card><MovementsTable productNames={names} /></Card>
      ) : (
        <Card>
          <div className="flex flex-wrap items-center gap-3 border-b border-zinc-200 p-3">
            <Input placeholder="Search by product or SKU" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} className="max-w-sm" aria-label="Search stock" />
            <label className="flex items-center gap-2 text-[13px] text-zinc-700">
              <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={low} onChange={(e) => { setLow(e.target.checked); setPage(1); }} />
              Low stock only
            </label>
          </div>
          {q.isLoading ? <Loading /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data!.items.length ? (
            <EmptyState title={low ? 'Nothing is low on stock.' : s ? 'No products match.' : 'No stock recorded yet.'} />
          ) : (
            <>
              <div className={table.wrap}>
                <table className={table.table}>
                  <thead className={table.thead}>
                    <tr>
                      <th className={table.th}>Product</th>
                      <th className={table.thNum}>In warehouse</th>
                      <th className={table.thNum}>Reserved</th>
                      <th className={table.thNum}>Available</th>
                      <th className={table.thNum}>Alert at</th>
                      <th className={table.th}>Unit</th>
                      {can('inventory.adjust') && <th className={table.th} />}
                    </tr>
                  </thead>
                  <tbody>
                    {q.data!.items.map((r) => (
                      <tr key={`${r.productId}-${r.warehouseId}`} className={table.tr}>
                        <td className={table.td}>
                          <Link href={`/products/${r.productId}`} className="font-medium text-zinc-900 hover:underline">{r.productName}</Link>
                          <div className="font-mono text-xs text-zinc-500">{r.sku}</div>
                        </td>
                        <td className={table.tdNum}>{qty(r.physicalQty)}</td>
                        <td className={`${table.tdNum} text-zinc-500`}>{Number(r.reservedQty) ? qty(r.reservedQty) : ''}</td>
                        <td className={`${table.tdNum} font-medium ${r.isLowStock ? 'text-red-700' : ''}`}>
                          {qty(r.availableQty)} {r.isLowStock && <Badge tone="red">Low</Badge>}
                        </td>
                        <td className={`${table.tdNum} text-zinc-500`}>{r.lowStockThreshold ? qty(r.lowStockThreshold) : ''}</td>
                        <td className={`${table.td} text-zinc-600`}>{r.baseUnit}</td>
                        {can('inventory.adjust') && (
                          <td className={`${table.td} text-right`}><Button size="sm" onClick={() => setAdjust(r)}>Adjust</Button></td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination page={page} pageSize={PAGE_SIZE} total={q.data!.total} onPage={setPage} />
            </>
          )}
        </Card>
      )}
      {adjust && <StockAdjustDialog productId={adjust.productId} productName={adjust.productName} open onClose={() => setAdjust(null)} />}
    </div>
  );
}

export default function StockPage() {
  return (
    <Suspense fallback={<Loading />}>
      <StockList />
    </Suspense>
  );
}
