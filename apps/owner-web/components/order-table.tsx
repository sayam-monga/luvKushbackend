'use client';

import type { OrderSummary } from '@wholesaleos/contracts';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { dateTime } from '@/lib/format';
import { age, OrderStatusBadge, PackProgress, UrgentTag } from './order-status';
import { Money, table } from './ui';

export function OrderTable({ items, showCustomer = true }: { items: OrderSummary[]; showCustomer?: boolean }) {
  const router = useRouter();
  const { can } = useAuth();
  const prices = can('pricing.read');
  return (
    <div className={table.wrap}>
      <table className={table.table}>
        <thead className={table.thead}>
          <tr>
            <th className={table.th}>Order</th>
            {showCustomer && <th className={table.th}>Customer</th>}
            <th className={table.th}>Items</th>
            <th className={table.th}>Status</th>
            {prices && <th className={table.thNum}>Subtotal</th>}
            <th className={table.thNum}>Age</th>
          </tr>
        </thead>
        <tbody>
          {items.map((o) => {
            const open = o.status === 'PENDING' || o.status === 'PICKING' || o.status === 'READY';
            return (
              <tr key={o.id} className={table.trLink} onClick={() => router.push(`/orders/${o.id}`)}>
                <td className={table.td}>
                  <div className="flex items-center gap-2 whitespace-nowrap">
                    <span className="font-medium text-zinc-900">{o.number}</span>
                    {o.isUrgent && open && <UrgentTag />}
                  </div>
                </td>
                {showCustomer && <td className={table.td}>{o.customerName}</td>}
                <td className={table.td}>
                  {o.status === 'PENDING' || o.status === 'PICKING'
                    ? <PackProgress picked={o.itemsPicked} total={o.itemsTotal} />
                    : <span className="tabular-nums text-zinc-600">{o.itemsTotal} item{o.itemsTotal === 1 ? '' : 's'}</span>}
                </td>
                <td className={table.td}><OrderStatusBadge status={o.status} picker={o.picker} /></td>
                {prices && <td className={table.tdNum}><Money value={o.subtotal} /></td>}
                <td className={`${table.tdNum} text-zinc-500`} title={dateTime(o.createdAt)}>{age(o.createdAt)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
