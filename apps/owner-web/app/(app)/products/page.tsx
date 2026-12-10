'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Badge, Card, EmptyState, ErrorState, Input, LinkButton, Loading, PageHeader, Pagination, table } from '@/components/ui';
import { productsApi } from '@/lib/api/endpoints';
import { useAuth, useFeatures } from '@/lib/auth';
import { amount, percent } from '@/lib/format';
import { useDebounce } from '@/lib/use-debounce';

// 50 rows per page: dense catalogue browsing without long scrolls
const PAGE_SIZE = 50;

export default function ProductsPage() {
  const router = useRouter();
  const { can } = useAuth();
  const { gst } = useFeatures();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const s = useDebounce(search.trim());
  const q = useQuery({
    queryKey: ['products', 'list', s, page],
    queryFn: () => productsApi.list({ search: s || undefined, page, pageSize: PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });

  return (
    <div>
      <PageHeader title="Products" actions={can('product.create') && <LinkButton href="/products/new" variant="primary">New product</LinkButton>} />
      <Card>
        <div className="border-b border-zinc-200 p-3">
          <Input placeholder="Search by name, SKU or barcode" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} className="max-w-md" aria-label="Search products" />
        </div>
        {q.isLoading ? <Loading /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data!.items.length ? (
          <EmptyState
            title={s ? 'No products match your search.' : 'No products yet.'}
            action={!s && can('product.create') ? <LinkButton href="/products/new" variant="primary" size="sm">New product</LinkButton> : undefined}
          />
        ) : (
          <>
            <div className={table.wrap}>
              <table className={table.table}>
                <thead className={table.thead}>
                  <tr>
                    <th className={table.th}>Product</th>
                    <th className={table.th}>Category</th>
                    <th className={table.th}>Brand</th>
                    {gst && <th className={table.th}>HSN</th>}
                    {gst && <th className={table.thNum}>GST</th>}
                    <th className={table.th}>Units</th>
                    <th className={table.thNum}>Base price (₹)</th>
                  </tr>
                </thead>
                <tbody>
                  {q.data!.items.map((p) => {
                    const base = p.units.find((u) => u.isBase);
                    return (
                      <tr key={p.id} className={table.trLink} onClick={() => router.push(`/products/${p.id}`)}>
                        <td className={table.td}>
                          <div className="font-medium text-zinc-900">{p.name} {!p.isActive && <Badge>Inactive</Badge>}</div>
                          <div className="font-mono text-xs text-zinc-500">{p.sku}</div>
                        </td>
                        <td className={table.td}>{p.category?.name}</td>
                        <td className={table.td}>{p.brand?.name}</td>
                        {gst && <td className={table.td}>{p.hsnCode}</td>}
                        {gst && <td className={table.tdNum}>{percent(p.taxRate)}</td>}
                        <td className={`${table.td} text-zinc-600`}>{p.units.map((u) => (u.isBase ? u.unitCode : `${u.unitCode} (${Number(u.conversionFactor)})`)).join(', ')}</td>
                        <td className={table.tdNum}>{base ? `${amount(base.sellingPrice)} / ${base.unitCode}` : ''}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination page={page} pageSize={PAGE_SIZE} total={q.data!.total} onPage={setPage} />
          </>
        )}
      </Card>
    </div>
  );
}
