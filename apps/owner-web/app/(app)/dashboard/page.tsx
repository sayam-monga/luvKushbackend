'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { InvoiceStatusBadge, PaymentStateBadge, PaymentStatusBadge } from '@/components/status';
import { Card, CardHeader, EmptyState, ErrorState, LinkButton, Loading, Money, PageHeader, Stat, table } from '@/components/ui';
import { ordersApi, reportsApi } from '@/lib/api/endpoints';
import { useAuth } from '@/lib/auth';
import { date, METHOD_LABELS, money } from '@/lib/format';

/** Warehouse queue counts. pageSize 1 because only the totals are needed. */
function OrderTiles() {
  const pack = useQuery({ queryKey: ['orders', 'count', 'PENDING,PICKING'], queryFn: () => ordersApi.list({ statuses: 'PENDING,PICKING', pageSize: 1 }) });
  const ready = useQuery({ queryKey: ['orders', 'count', 'READY'], queryFn: () => ordersApi.list({ statuses: 'READY', pageSize: 1 }) });
  const n = (v: number | undefined) => (v === undefined ? '…' : v);
  return (
    <>
      <Stat label="Orders to pack" value={n(pack.data?.total)} sub="Waiting in the warehouse" href="/orders?tab=pack" />
      <Stat label="Ready to bill" value={n(ready.data?.total)} sub="Packed, no bill yet" href="/orders?tab=ready" />
    </>
  );
}

export default function DashboardPage() {
  const { can } = useAuth();
  const router = useRouter();
  const canReport = can('report.read');
  const canOrders = can('order.read');
  const q = useQuery({ queryKey: ['dashboard'], queryFn: reportsApi.dashboard, enabled: canReport });
  const d = q.data;

  return (
    <div>
      <PageHeader
        title="Dashboard"
        actions={
          <>
            {can('customer.create') && <LinkButton href="/customers?new=1">New customer</LinkButton>}
            {can('payment.create') && <LinkButton href="/payments/new">Record payment</LinkButton>}
            {can('order.create') && <LinkButton href="/orders/new">New order</LinkButton>}
            {can('invoice.create') && <LinkButton href="/invoices/new" variant="primary">New bill</LinkButton>}
          </>
        }
      />

      {!canReport ? (
        canOrders ? (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-5"><OrderTiles /></div>
        ) : <Card><EmptyState title="Business summaries need the reports permission." /></Card>
      ) : q.isLoading ? (
        <Loading />
      ) : q.isError ? (
        <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card>
      ) : d ? (
        <div className="space-y-6">
          <div className={canOrders ? 'grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-5' : 'grid grid-cols-2 gap-3 lg:grid-cols-4'}>
            {canOrders && <OrderTiles />}
            <Stat label="Total receivable" value={money(d.totalReceivable)} href="/reports/outstanding" sub="Across all customers" />
            <Stat
              label="Overdue"
              value={money(d.overdueReceivable)}
              tone={Number(d.overdueReceivable) > 0 ? 'danger' : 'default'}
              sub={d.invoicesDueToday ? `${d.invoicesDueToday} bill${d.invoicesDueToday === 1 ? '' : 's'} due today` : 'Past due date'}
              href="/invoices?overdueOnly=1"
            />
            <Stat
              label="Cheques in hand"
              value={money(d.chequesInHandAmount)}
              sub={`${d.chequesInHandCount} cheque${d.chequesInHandCount === 1 ? '' : 's'} not yet cleared`}
              href="/payments/cheques"
            />
            <Stat label="Collected this month" value={money(d.monthCollections)} href="/payments" />
            <Stat label="Sales today" value={money(d.todaySales)} />
            <Stat label="Sales this month" value={money(d.monthSales)} href="/invoices" />
            <Stat label="Collected today" value={money(d.todayCollections)} href="/payments" />
            <Stat
              label="Low stock"
              value={<span className="tabular-nums">{d.lowStockCount}</span>}
              tone={d.lowStockCount > 0 ? 'warning' : 'default'}
              sub={d.lowStockCount === 1 ? 'product below alert level' : 'products below alert level'}
              href="/stock?low=1"
            />
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <Card>
              <CardHeader title="Recent bills" actions={<Link href="/invoices" className="text-[12px] text-zinc-500 hover:text-zinc-900">View all</Link>} />
              {d.recentInvoices.length === 0 ? (
                <EmptyState title="No bills yet." action={can('invoice.create') ? <LinkButton href="/invoices/new" size="sm">New bill</LinkButton> : undefined} />
              ) : (
                <div className={table.wrap}>
                  <table className={table.table}>
                    <thead className={table.thead}>
                      <tr><th className={table.th}>Bill</th><th className={table.th}>Customer</th><th className={table.th}>Status</th><th className={table.thNum}>Amount</th><th className={table.thNum}>Balance</th></tr>
                    </thead>
                    <tbody>
                      {d.recentInvoices.map((i) => (
                        <tr key={i.id} className={table.trLink} onClick={() => router.push(`/invoices/${i.id}`)}>
                          <td className={table.td}>
                            <div className="whitespace-nowrap font-medium text-zinc-900">{i.number ?? 'Draft'}</div>
                            <div className="text-[12px] text-zinc-500">{date(i.invoiceDate)}</div>
                          </td>
                          <td className={table.td}>{i.customerName}</td>
                          <td className={table.td}>
                            {i.status !== 'POSTED' ? <InvoiceStatusBadge status={i.status} /> : <PaymentStatusBadge status={i.paymentStatus} daysOverdue={i.daysOverdue} />}
                          </td>
                          <td className={table.tdNum}><Money value={i.grandTotal} /></td>
                          <td className={table.tdNum}>{i.status === 'POSTED' ? <Money value={i.balanceDue} /> : ''}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
            <Card>
              <CardHeader title="Recent payments" actions={<Link href="/payments" className="text-[12px] text-zinc-500 hover:text-zinc-900">View all</Link>} />
              {d.recentPayments.length === 0 ? (
                <EmptyState title="No payments recorded yet." action={can('payment.create') ? <LinkButton href="/payments/new" size="sm">Record payment</LinkButton> : undefined} />
              ) : (
                <div className={table.wrap}>
                  <table className={table.table}>
                    <thead className={table.thead}>
                      <tr><th className={table.th}>Receipt</th><th className={table.th}>Customer</th><th className={table.th}>Method</th><th className={table.thNum}>Amount</th></tr>
                    </thead>
                    <tbody>
                      {d.recentPayments.map((p) => (
                        <tr key={p.id} className={table.trLink} onClick={() => router.push(`/payments/${p.id}`)}>
                          <td className={table.td}>
                            <div className="whitespace-nowrap font-medium text-zinc-900">{p.number}</div>
                            <div className="text-[12px] text-zinc-500">{date(p.paymentDate)}</div>
                          </td>
                          <td className={table.td}>{p.customerName}</td>
                          <td className={table.td}>
                            <span className="inline-flex items-center gap-2">
                              {METHOD_LABELS[p.method] ?? p.method}
                              {(p.status !== 'RECORDED' || (p.chequeStatus && p.chequeStatus !== 'CLEARED')) && <PaymentStateBadge p={p} />}
                            </span>
                          </td>
                          <td className={table.tdNum}><Money value={p.amount} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>
        </div>
      ) : null}
    </div>
  );
}
