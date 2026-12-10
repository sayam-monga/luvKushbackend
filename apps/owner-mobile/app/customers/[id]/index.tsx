import { zodResolver } from '@hookform/resolvers/zod';
import { openingBalanceRequest } from '@wholesaleos/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { View } from 'react-native';
import { z } from 'zod';
import { balanceWords } from '../../../components/balance';
import { InvoiceRow, PaymentRow } from '../../../components/billing-rows';
import { CustomerLedgerView } from '../../../components/customer-ledger';
import { Banner, Button, Card, Chips, DateInput, EmptyState, ErrorBanner, ErrorState, Field, Input, Loading, Money, Row, Screen, Segmented, Sheet, T } from '../../../components/ui';
import { customersApi, invoicesApi, paymentsApi } from '../../../lib/api/endpoints';
import { ApiError } from '../../../lib/api/errors';
import type { Customer } from '../../../lib/api/types';
import { useAuth, useFeatures } from '../../../lib/auth';
import { isValidIsoDate, money, num, todayIso } from '../../../lib/format';
import { haptic } from '../../../lib/haptics';
import { usePaged } from '../../../lib/hooks/use-paged';
import { colors } from '../../../lib/theme';

type Tab = 'ledger' | 'outstanding' | 'invoices' | 'payments';

function MoreButton({ onMore, hasMore, loading }: { onMore: () => void; hasMore: boolean; loading: boolean }) {
  if (!hasMore) return null;
  return <View style={{ padding: 12 }}><Button label="Show more" loading={loading} onPress={onMore} /></View>;
}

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
    <View>
      <Card>
        {buckets.map(([label, v], i) => (
          <Row key={label} title={label} right={<Money value={v} weight="medium" color={i >= 2 && num(v) > 0 ? colors.danger : colors.text} />} last={i === buckets.length - 1} />
        ))}
      </Card>
      {num(o.unallocatedCredit) > 0 && (
        <View style={{ marginTop: 12 }}>
          <Banner tone="green">{`Advance with us: ${money(o.unallocatedCredit)}. It will be used against the next bills.`}</Banner>
        </View>
      )}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 20, marginBottom: 8 }}>
        <T v="label" color={colors.muted}>Open bills</T>
        <T v="small" color={colors.muted}>Overdue <Money value={o.overdueAmount} v="small" weight="medium" color={num(o.overdueAmount) > 0 ? colors.danger : colors.text} /></T>
      </View>
      <Card>
        {o.openInvoices.length ? o.openInvoices.map((i, idx, arr) => <InvoiceRow key={i.id} i={i} showCustomer={false} last={idx === arr.length - 1} />) : <EmptyState title="No unpaid bills." />}
      </Card>
    </View>
  );
}

function InvoicesTab({ customerId }: { customerId: string }) {
  const q = usePaged(['invoices', 'list', { customerId }], (page, pageSize) => invoicesApi.list({ customerId, page, pageSize }));
  return (
    <Card>
      {q.isLoading ? <Loading /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.items.length ? (
        <>
          {q.items.map((i, idx, arr) => <InvoiceRow key={i.id} i={i} showCustomer={false} last={idx === arr.length - 1 && !q.hasNextPage} />)}
          <MoreButton onMore={q.loadMore} hasMore={!!q.hasNextPage} loading={q.isFetchingNextPage} />
        </>
      ) : <EmptyState title="No bills for this customer yet." />}
    </Card>
  );
}

function PaymentsTab({ customerId }: { customerId: string }) {
  const q = usePaged(['payments', 'list', { customerId }], (page, pageSize) => paymentsApi.list({ customerId, page, pageSize }));
  return (
    <Card>
      {q.isLoading ? <Loading /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.items.length ? (
        <>
          {q.items.map((p, idx, arr) => <PaymentRow key={p.id} p={p} showCustomer={false} last={idx === arr.length - 1 && !q.hasNextPage} />)}
          <MoreButton onMore={q.loadMore} hasMore={!!q.hasNextPage} loading={q.isFetchingNextPage} />
        </>
      ) : <EmptyState title="No payments recorded for this customer yet." />}
    </Card>
  );
}

const obForm = z.object({
  direction: z.enum(['owes', 'advance']),
  amount: z.string().regex(/^\d+(\.\d{1,2})?$/, 'Enter an amount like 15000 or 15000.50').refine((v) => Number(v) > 0, 'Amount must be more than 0'),
  asOf: z.string().refine(isValidIsoDate, 'Enter a date like 2026-04-01'),
  notes: z.string().max(500).optional(),
});
type ObForm = z.infer<typeof obForm>;

function OpeningBalanceSheet({ customer, open, onClose }: { customer: Customer; open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const { control, handleSubmit, reset, formState: { errors } } = useForm<ObForm>({
    resolver: zodResolver(obForm),
    defaultValues: { direction: 'owes', amount: '', asOf: todayIso(), notes: '' },
  });
  const m = useMutation({
    mutationFn: (v: ObForm) => {
      const body = openingBalanceRequest.parse({ amount: v.direction === 'advance' ? `-${v.amount}` : v.amount, asOf: v.asOf, notes: v.notes || undefined });
      return customersApi.setOpeningBalance(customer.id, { amount: body.amount, asOf: v.asOf, notes: body.notes });
    },
    onSuccess: () => {
      haptic.success();
      for (const k of ['ledger', 'outstanding', 'invoices', 'outstanding-report', 'dashboard']) void qc.invalidateQueries({ queryKey: [k] });
      reset();
      onClose();
    },
  });
  const exists = m.error instanceof ApiError && m.error.code === 'OPENING_BALANCE_EXISTS';
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Set opening balance"
      footer={<><Button label="Cancel" flex onPress={onClose} /><Button label="Save" variant="primary" flex loading={m.isPending} onPress={handleSubmit((v) => m.mutate(v))} /></>}
    >
      <T color={colors.text2} style={{ marginBottom: 14 }}>What this customer owed you, or paid in advance, before you started using WholesaleOS.</T>
      <Field label="Customer is">
        <Controller control={control} name="direction" render={({ field }) => (
          <Chips value={field.value} onChange={field.onChange} options={[{ value: 'owes', label: 'Owing you' }, { value: 'advance', label: 'Holding advance' }]} />
        )} />
      </Field>
      <Field label="Amount (₹)" error={errors.amount?.message}>
        <Controller control={control} name="amount" render={({ field }) => (
          <Input value={field.value} onChangeText={(t) => field.onChange(t.replace(/[,\s₹]/g, ''))} keyboardType="decimal-pad" numeric invalid={!!errors.amount} accessibilityLabel="Amount" />
        )} />
      </Field>
      <Field label="As of" error={errors.asOf?.message}>
        <Controller control={control} name="asOf" render={({ field }) => <DateInput value={field.value} onChange={field.onChange} invalid={!!errors.asOf} accessibilityLabel="As of date" />} />
      </Field>
      <Field label="Note (optional)">
        <Controller control={control} name="notes" render={({ field }) => <Input value={field.value ?? ''} onChangeText={field.onChange} accessibilityLabel="Note" />} />
      </Field>
      {exists ? <Banner tone="amber">An opening balance is already set for this customer. It cannot be changed here.</Banner> : <ErrorBanner error={m.error} />}
    </Sheet>
  );
}

export default function CustomerDetailScreen() {
  const { id, tab: tabParam } = useLocalSearchParams<{ id: string; tab?: Tab }>();
  const router = useRouter();
  const qc = useQueryClient();
  const { can } = useAuth();
  const { gst } = useFeatures();
  const [tab, setTab] = useState<Tab>(tabParam && ['ledger', 'outstanding', 'invoices', 'payments'].includes(tabParam) ? tabParam : 'ledger');
  const [obOpen, setObOpen] = useState(false);

  const cq = useQuery({ queryKey: ['customer', id], queryFn: () => customersApi.get(id) });
  const canSeeMoney = can('invoice.read');
  const oq = useQuery({ queryKey: ['outstanding', id], queryFn: () => customersApi.outstanding(id), enabled: canSeeMoney });

  if (cq.isLoading) return <Screen><Loading /></Screen>;
  if (cq.isError) return <Screen><Card><ErrorState error={cq.error} onRetry={() => cq.refetch()} /></Card></Screen>;
  const c = cq.data!;
  const b = balanceWords(oq.data?.balance);

  return (
    <Screen onRefresh={() => Promise.all([cq.refetch(), qc.invalidateQueries({ queryKey: ['ledger', id] }), qc.invalidateQueries({ queryKey: ['outstanding', id] })])}>
      <Stack.Screen options={{ title: c.name }} />
      <T v="small" color={colors.muted}>{[c.code, c.phone, gst && c.gstin ? `GSTIN ${c.gstin}` : null].filter(Boolean).join(' · ')}</T>

      {canSeeMoney && (
        <Card padded style={{ marginTop: 12 }}>
          <T v="caption" color={colors.muted}>{oq.data ? (b.tone === 'zero' ? 'Balance' : b.tone === 'advance' ? 'Advance held' : 'Currently owes') : 'Balance'}</T>
          <T v="title" num color={b.tone === 'advance' ? colors.success : b.tone === 'zero' ? colors.muted : colors.text} style={{ marginTop: 2 }}>
            {oq.isLoading ? '...' : oq.isError ? 'Could not load' : b.tone === 'zero' ? 'Settled' : b.amount}
          </T>
          {oq.data && num(oq.data.overdueAmount) > 0 ? <T v="small" color={colors.danger} num style={{ marginTop: 2 }}>Overdue <Money value={oq.data.overdueAmount} v="small" weight="medium" color={colors.danger} /></T> : null}
          {oq.data && num(oq.data.unallocatedCredit) > 0 && b.tone === 'owes' ? <T v="small" color={colors.success} style={{ marginTop: 2 }}>Advance with us: <Money value={oq.data.unallocatedCredit} v="small" color={colors.success} /></T> : null}
          {c.paymentTermsDays != null ? <T v="caption" color={colors.muted} style={{ marginTop: 6 }}>{`Payment terms ${c.paymentTermsDays} days`}</T> : null}
        </Card>
      )}

      <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
        {can('invoice.create') && <Button label="New bill" variant="primary" flex onPress={() => router.push({ pathname: '/invoices/new', params: { customerId: c.id } })} />}
        {can('payment.create') && <Button label="Record payment" flex onPress={() => router.push({ pathname: '/payments/new', params: { customerId: c.id } })} />}
      </View>
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
        {can('accounting.manage') && <Button label="Opening balance" flex onPress={() => setObOpen(true)} />}
        {can('customer.update') && <Button label="Edit customer" flex onPress={() => router.push(`/customers/${c.id}/edit`)} />}
      </View>

      <View style={{ marginTop: 16, marginBottom: 12 }}>
        <Segmented<Tab>
          value={tab}
          onChange={setTab}
          options={[{ value: 'ledger', label: 'Ledger' }, { value: 'outstanding', label: 'Outstanding' }, { value: 'invoices', label: 'Bills' }, { value: 'payments', label: 'Payments' }]}
        />
      </View>

      {tab === 'ledger' && <CustomerLedgerView customer={c} />}
      {tab === 'outstanding' && <OutstandingTab customerId={c.id} />}
      {tab === 'invoices' && <InvoicesTab customerId={c.id} />}
      {tab === 'payments' && <PaymentsTab customerId={c.id} />}

      <OpeningBalanceSheet customer={c} open={obOpen} onClose={() => setObOpen(false)} />
    </Screen>
  );
}
