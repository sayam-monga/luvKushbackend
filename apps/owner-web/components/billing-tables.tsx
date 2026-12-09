'use client';

import type { InvoiceSummary, Payment } from '@wholesaleos/contracts';
import { useRouter } from 'next/navigation';
import { date, METHOD_LABELS } from '@/lib/format';
import { InvoiceStatusBadge, PaymentStatusBadge, PaymentStateBadge } from './status';
import { Money, table } from './ui';

export function isOpeningBalanceNumber(n: string | null | undefined) {
  return !!n && n.startsWith('OB/');
}

export function InvoiceTable({ items, showCustomer = true }: { items: InvoiceSummary[]; showCustomer?: boolean }) {
  const router = useRouter();
  return (
    <div className={table.wrap}>
      <table className={table.table}>
        <thead className={table.thead}>
          <tr>
            <th className={table.th}>Bill no.</th>
            <th className={table.th}>Date</th>
            {showCustomer && <th className={table.th}>Customer</th>}
            <th className={table.th}>Due</th>
            <th className={table.th}>Status</th>
            <th className={table.thNum}>Amount</th>
            <th className={table.thNum}>Paid</th>
            <th className={table.thNum}>Balance</th>
          </tr>
        </thead>
        <tbody>
          {items.map((i) => (
            <tr key={i.id} className={table.trLink} onClick={() => router.push(`/invoices/${i.id}`)}>
              <td className={table.td}>
                <span className="font-medium text-zinc-900">{i.number ?? 'Draft'}</span>
                {isOpeningBalanceNumber(i.number) && <div className="text-xs text-zinc-500">Opening balance</div>}
              </td>
              <td className={`${table.td} whitespace-nowrap`}>{date(i.invoiceDate)}</td>
              {showCustomer && <td className={table.td}>{i.customerName}</td>}
              <td className={`${table.td} whitespace-nowrap`}>{i.status === 'POSTED' ? date(i.dueDate) : ''}</td>
              <td className={table.td}>
                <div className="flex gap-1">
                  {i.status !== 'POSTED' ? <InvoiceStatusBadge status={i.status} /> : <PaymentStatusBadge status={i.paymentStatus} daysOverdue={i.daysOverdue} />}
                </div>
              </td>
              <td className={table.tdNum}><Money value={i.grandTotal} /></td>
              <td className={table.tdNum}><Money value={i.amountPaid} /></td>
              <td className={`${table.tdNum} font-medium`}>{i.status === 'POSTED' ? <Money value={i.balanceDue} /> : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function PaymentTable({ items, showCustomer = true }: { items: Payment[]; showCustomer?: boolean }) {
  const router = useRouter();
  return (
    <div className={table.wrap}>
      <table className={table.table}>
        <thead className={table.thead}>
          <tr>
            <th className={table.th}>Receipt no.</th>
            <th className={table.th}>Date</th>
            {showCustomer && <th className={table.th}>Customer</th>}
            <th className={table.th}>Method</th>
            <th className={table.th}>Reference</th>
            <th className={table.th}>Status</th>
            <th className={table.thNum}>Amount</th>
            <th className={table.thNum}>Advance</th>
          </tr>
        </thead>
        <tbody>
          {items.map((p) => (
            <tr key={p.id} className={table.trLink} onClick={() => router.push(`/payments/${p.id}`)}>
              <td className={table.td}><span className="font-medium text-zinc-900">{p.number}</span></td>
              <td className={`${table.td} whitespace-nowrap`}>{date(p.paymentDate)}</td>
              {showCustomer && <td className={table.td}>{p.customerName}</td>}
              <td className={table.td}>{METHOD_LABELS[p.method] ?? p.method}</td>
              <td className={`${table.td} text-xs text-zinc-600`}>
                {[p.reference, p.bankName].filter(Boolean).join(' · ')}
              </td>
              <td className={table.td}><PaymentStateBadge p={p} /></td>
              <td className={`${table.tdNum} ${p.status !== 'RECORDED' ? 'text-zinc-400 line-through' : ''}`}><Money value={p.amount} /></td>
              <td className={table.tdNum}>{Number(p.unallocatedAmount) > 0 ? <span className="text-emerald-700"><Money value={p.unallocatedAmount} /></span> : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
