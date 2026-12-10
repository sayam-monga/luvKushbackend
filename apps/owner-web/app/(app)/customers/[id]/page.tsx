'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { openingBalanceRequest } from '@wholesaleos/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { InvoiceTable, PaymentTable } from '@/components/billing-tables';
import { balanceWords } from '@/components/balance';
import { CustomerForm } from '@/components/customer-form';
import { CustomerLedgerView } from '@/components/customer-ledger';
import {
  Alert, Badge, Button, Card, CardHeader, Dialog, EmptyState, ErrorAlert, ErrorState, Field, Input, LinkButton, Loading,
  Money, PageHeader, Pagination, Tabs, Textarea,
} from '@/components/ui';
import { ApiError } from '@/lib/api/client';
import { customersApi, invoicesApi, ordersApi, paymentsApi } from '@/lib/api/endpoints';
import { OrderTable } from '@/components/order-table';
import type { Customer } from '@/lib/api/types';
import { useAuth, useFeatures } from '@/lib/auth';
import { todayIso } from '@/lib/format';

type Tab = 'overview' | 'ledger' | 'outstanding' | 'orders' | 'invoices' | 'payments';
const TABS: Tab[] = ['overview', 'ledger', 'outstanding', 'orders', 'invoices', 'payments'];
// Customer sub-lists show recent documents; 25 is one comfortable screen
const SUBLIST_PAGE_SIZE = 25;

function OutstandingTab({ customerId }: { customerId: string }) {
  const q = useQuery({ queryKey: ['outstanding', customerId], queryFn: () => customersApi.outstanding(customerId) });
  if (q.isLoading) return <Loading />;
  if (q.isError) return <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card>;
  const o = q.data!;
  const buckets: [string, string][] = [
    ['Not yet due', o.aging.current], ['1 to 30 days', o.aging.d1_30], ['31 to 60 days', o.aging.d31_60],
    ['61 to 90 days', o.aging.d61_90], ['Over 90 days', o.aging.d90_plus],
  ];
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {buckets.map(([label, v], i) => (
          <div key={label} className="rounded-lg border border-zinc-200 bg-white px-3 py-2.5">
            <div className="text-xs text-zinc-500">{label}</div>
            <div className={`mt-0.5 font-semibold tabular-nums ${i >= 2 && Number(v) > 0 ? 'text-red-700' : ''}`}><Money value={v} /></div>
          </div>
        ))}
      </div>
      {Number(o.unallocatedCredit) > 0 && (
        <Alert tone="info">
          Advance with us: <Money value={o.unallocatedCredit} className="font-medium" />. It will be used against the next bills.
        </Alert>
      )}
      <Card>
        <CardHeader title="Open bills" actions={<span className="text-xs text-zinc-500">Overdue: <Money value={o.overdueAmount} className={Number(o.overdueAmount) > 0 ? 'font-medium text-red-700' : 'font-medium text-zinc-900'} /></span>} />
        {o.openInvoices.length ? <InvoiceTable items={o.openInvoices} showCustomer={false} /> : <EmptyState title="No unpaid bills" />}
      </Card>
    </div>
  );
}

function InvoicesTab({ customerId }: { customerId: string }) {
  const [page, setPage] = useState(1);
  const q = useQuery({
    queryKey: ['invoices', 'list', { customerId, page }],
    queryFn: () => invoicesApi.list({ customerId, page, pageSize: SUBLIST_PAGE_SIZE }),
  });
  return (
    <Card>
      {q.isLoading ? <Loading /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.data!.items.length ? (
        <>
          <InvoiceTable items={q.data!.items} showCustomer={false} />
          <Pagination page={page} pageSize={SUBLIST_PAGE_SIZE} total={q.data!.total} onPage={setPage} />
        </>
      ) : <EmptyState title="No bills for this customer yet" />}
    </Card>
  );
}

function OrdersTab({ customerId }: { customerId: string }) {
  const [page, setPage] = useState(1);
  const q = useQuery({
    queryKey: ['orders', 'list', { customerId, page }],
    queryFn: () => ordersApi.list({ customerId, page, pageSize: SUBLIST_PAGE_SIZE }),
  });
  return (
    <Card>
      {q.isLoading ? <Loading /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.data!.items.length ? (
        <>
          <OrderTable items={q.data!.items} showCustomer={false} />
          <Pagination page={page} pageSize={SUBLIST_PAGE_SIZE} total={q.data!.total} onPage={setPage} />
        </>
      ) : <EmptyState title="No orders for this customer yet" />}
    </Card>
  );
}

function PaymentsTab({ customerId }: { customerId: string }) {
  const [page, setPage] = useState(1);
  const q = useQuery({
    queryKey: ['payments', 'list', { customerId, page }],
    queryFn: () => paymentsApi.list({ customerId, page, pageSize: SUBLIST_PAGE_SIZE }),
  });
  return (
    <Card>
      {q.isLoading ? <Loading /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.data!.items.length ? (
        <>
          <PaymentTable items={q.data!.items} showCustomer={false} />
          <Pagination page={page} pageSize={SUBLIST_PAGE_SIZE} total={q.data!.total} onPage={setPage} />
        </>
      ) : <EmptyState title="No payments recorded for this customer yet" />}
    </Card>
  );
}

const obForm = z.object({
  direction: z.enum(['owes', 'advance']),
  amount: z.string().regex(/^\d+(\.\d{1,2})?$/, 'Enter an amount like 15000 or 15000.50').refine((v) => Number(v) > 0, 'Amount must be more than 0'),
  asOf: z.string().min(1, 'Choose a date'),
  notes: z.string().max(500).optional(),
});
type ObForm = z.infer<typeof obForm>;

function OpeningBalanceDialog({ customer, open, onClose }: { customer: Customer; open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const form = useForm<ObForm>({ resolver: zodResolver(obForm), defaultValues: { direction: 'owes', amount: '', asOf: todayIso(), notes: '' } });
  const m = useMutation({
    mutationFn: (v: ObForm) => {
      const body = openingBalanceRequest.parse({
        amount: v.direction === 'advance' ? `-${v.amount}` : v.amount,
        asOf: v.asOf,
        notes: v.notes || undefined,
      });
      return customersApi.setOpeningBalance(customer.id, { amount: body.amount, asOf: v.asOf, notes: body.notes });
    },
    onSuccess: () => {
      for (const k of ['ledger', 'outstanding', 'invoices', 'outstanding-report', 'dashboard']) qc.invalidateQueries({ queryKey: [k] });
      onClose();
    },
  });
  const e = form.formState.errors;
  const exists = m.error instanceof ApiError && m.error.code === 'OPENING_BALANCE_EXISTS';
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Set opening balance"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={m.isPending} onClick={form.handleSubmit((v) => m.mutate(v))}>Save opening balance</Button>
        </>
      }
    >
      <form className="space-y-3" onSubmit={form.handleSubmit((v) => m.mutate(v))}>
        <p className="text-sm text-zinc-600">Carry forward what {customer.name} owed (or had paid in advance) before you started using WholesaleOS. This can be set only once.</p>
        {exists ? <Alert tone="warning">This customer already has an opening balance. Cancel that entry first if it needs changing.</Alert> : <ErrorAlert error={m.error} />}
        <div className="flex gap-4 text-sm">
          <label className="flex items-center gap-1.5"><input type="radio" value="owes" {...form.register('direction')} /> Customer owes me</label>
          <label className="flex items-center gap-1.5"><input type="radio" value="advance" {...form.register('direction')} /> I hold an advance</label>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount (₹)" required error={e.amount?.message}><Input inputMode="decimal" className="text-right tabular-nums" {...form.register('amount')} /></Field>
          <Field label="As of date" required error={e.asOf?.message}><Input type="date" max={todayIso()} {...form.register('asOf')} /></Field>
        </div>
        <Field label="Notes"><Textarea rows={2} {...form.register('notes')} /></Field>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

function CustomerDetail() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const params = useSearchParams();
  const { can } = useAuth();
  const { gst } = useFeatures();
  const tabParam = params.get('tab') as Tab | null;
  const tab: Tab = tabParam && TABS.includes(tabParam) ? tabParam : 'ledger';
  const [obOpen, setObOpen] = useState(false);
  const setTab = (t: Tab) => router.replace(`/customers/${id}?tab=${t}`, { scroll: false });

  const cq = useQuery({ queryKey: ['customer', id], queryFn: () => customersApi.get(id) });
  const canSeeMoney = can('invoice.read');
  const oq = useQuery({ queryKey: ['outstanding', id], queryFn: () => customersApi.outstanding(id), enabled: canSeeMoney });

  if (cq.isLoading) return <Loading />;
  if (cq.isError) return <Card><ErrorState error={cq.error} onRetry={() => cq.refetch()} /></Card>;
  const c = cq.data!;
  const balance = oq.data?.balance;
  const bal = Number(balance ?? 0);

  return (
    <div>
      <PageHeader
        back={{ href: '/customers', label: 'Customers' }}
        title={<span className="flex items-center gap-2">{c.name}{!c.isActive && <Badge>Inactive</Badge>}</span>}
        subtitle={[c.code, c.phone, gst && c.gstin ? `GSTIN ${c.gstin}` : null].filter(Boolean).join(' · ')}
        actions={
          <>
            {can('accounting.manage') && <Button onClick={() => setObOpen(true)}>Set opening balance</Button>}
            {can('payment.create') && <LinkButton href={`/payments/new?customerId=${c.id}`}>Record payment</LinkButton>}
            {can('order.create') && <LinkButton href={`/orders/new?customerId=${c.id}`}>New order</LinkButton>}
            {can('invoice.create') && <LinkButton href={`/invoices/new?customerId=${c.id}`} variant="primary">New bill</LinkButton>}
          </>
        }
      />

      {canSeeMoney && (
        <div className="no-print mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
          <div className="col-span-2 rounded-lg border border-zinc-200 bg-white px-4 py-3">
            <div className="text-xs font-medium text-zinc-500">{oq.data ? balanceWords(balance).label : 'Balance'}</div>
            <div className={`mt-0.5 text-2xl font-semibold tabular-nums ${bal < 0 ? 'text-emerald-700' : bal === 0 ? 'text-zinc-500' : 'text-zinc-900'}`}>
              {oq.isLoading ? '…' : oq.isError ? <span className="text-sm text-red-600">Could not load</span> : balanceWords(balance).amount}
            </div>
            {oq.data && Number(oq.data.unallocatedCredit) > 0 && bal > 0 && (
              <div className="text-xs text-emerald-700">Advance with us: <Money value={oq.data.unallocatedCredit} /></div>
            )}
          </div>
          <div className="rounded-lg border border-zinc-200 bg-white px-4 py-3">
            <div className="text-xs font-medium text-zinc-500">Overdue</div>
            <div className={`mt-0.5 text-lg font-semibold tabular-nums ${Number(oq.data?.overdueAmount ?? 0) > 0 ? 'text-red-700' : ''}`}>
              {oq.data ? <Money value={oq.data.overdueAmount} /> : '…'}
            </div>
          </div>
          <div className="rounded-lg border border-zinc-200 bg-white px-4 py-3">
            <div className="text-xs font-medium text-zinc-500">Payment terms</div>
            <div className="mt-0.5 text-lg font-semibold">{c.paymentTermsDays != null ? `${c.paymentTermsDays} days` : 'Not set'}</div>
          </div>
        </div>
      )}

      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'ledger', label: 'Ledger' },
          { value: 'outstanding', label: 'Outstanding', count: oq.data?.openInvoices.length },
          ...(can('order.read') ? [{ value: 'orders' as Tab, label: 'Orders' }] : []),
          { value: 'invoices', label: 'Bills' },
          { value: 'payments', label: 'Payments' },
          { value: 'overview', label: 'Details' },
        ]}
      />

      {tab === 'overview' && (
        <Card className="max-w-3xl">
          <CardHeader title="Customer details" />
          <div className="p-4">
            {can('customer.update') ? (
              <CustomerForm key={c.version} customer={c} onSaved={() => cq.refetch()} />
            ) : (
              <Alert>You can view this customer but not edit it.</Alert>
            )}
          </div>
        </Card>
      )}
      {tab === 'ledger' && <CustomerLedgerView customer={c} />}
      {tab === 'outstanding' && <OutstandingTab customerId={c.id} />}
      {tab === 'orders' && <OrdersTab customerId={c.id} />}
      {tab === 'invoices' && <InvoicesTab customerId={c.id} />}
      {tab === 'payments' && <PaymentsTab customerId={c.id} />}

      <OpeningBalanceDialog customer={c} open={obOpen} onClose={() => setObOpen(false)} />
    </div>
  );
}

export default function CustomerDetailPage() {
  return (
    <Suspense fallback={<Loading />}>
      <CustomerDetail />
    </Suspense>
  );
}
