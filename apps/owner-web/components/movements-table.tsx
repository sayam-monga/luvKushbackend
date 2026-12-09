'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { inventoryApi } from '@/lib/api/endpoints';
import { dateTime, qty } from '@/lib/format';
import { OPERATION_LABELS } from './stock-adjust';
import { EmptyState, ErrorState, Loading, Pagination, table } from './ui';

// 25 movements per page; history is read in recent-first slices
const PAGE_SIZE = 25;

export function MovementsTable({ productId, productNames }: { productId?: string; productNames?: Map<string, string> }) {
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ['movements', productId, page], queryFn: () => inventoryApi.movements({ productId, page, pageSize: PAGE_SIZE }) });
  if (q.isLoading) return <Loading />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data!.items.length) return <EmptyState title="No stock movements yet." />;
  return (
    <>
      <div className={table.wrap}>
        <table className={table.table}>
          <thead className={table.thead}>
            <tr>
              <th className={table.th}>When</th>
              {!productId && <th className={table.th}>Product</th>}
              <th className={table.th}>Type</th>
              <th className={table.th}>Reason</th>
              <th className={table.thNum}>Change (base)</th>
              <th className={table.thNum}>Balance after</th>
            </tr>
          </thead>
          <tbody>
            {q.data!.items.map((m) => (
              <tr key={m.id} className={table.tr}>
                <td className={`${table.td} whitespace-nowrap text-zinc-600`}>{dateTime(m.createdAt)}</td>
                {!productId && <td className={table.td}>{productNames?.get(m.productId) ?? ''}</td>}
                <td className={table.td}>{OPERATION_LABELS[m.type] ?? m.type}</td>
                <td className={`${table.td} text-zinc-600`}>{m.reason ?? (m.referenceType ? m.referenceType.toLowerCase() : '')}</td>
                <td className={`${table.tdNum} ${Number(m.quantity) < 0 ? 'text-red-700' : 'text-emerald-700'}`}>{Number(m.quantity) > 0 ? '+' : ''}{qty(m.quantity)}</td>
                <td className={table.tdNum}>{qty(m.balanceAfter)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination page={page} pageSize={PAGE_SIZE} total={q.data!.total} onPage={setPage} />
    </>
  );
}
