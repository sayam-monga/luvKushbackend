import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { ScannerModal } from '../../components/scanner';
import { BillBadge, PaymentStateBadge } from '../../components/status';
import { Button, Card, EmptyState, ErrorState, Loading, Money, Row, Screen, SectionTitle, Stat, T, LinkText } from '../../components/ui';
import { notificationsApi, productsApi, reportsApi } from '../../lib/api/endpoints';
import { ApiError, errorMessage } from '../../lib/api/errors';
import { useAuth } from '../../lib/auth';
import { date, METHOD_LABELS, money, num } from '../../lib/format';
import { looksLikeSticker, parseStickerCode } from '../../lib/stickers';
import { colors } from '../../lib/theme';

export default function HomeScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { can, session } = useAuth();
  const [scanning, setScanning] = useState(false);
  const canReport = can('report.read');
  const unread = useQuery({ queryKey: ['notifications', 'unread'], queryFn: () => notificationsApi.list({ pageSize: 1 }) }).data?.unread ?? 0;
  const q = useQuery({ queryKey: ['dashboard'], queryFn: reportsApi.dashboard, enabled: canReport });
  const d = q.data;

  return (
    <Screen title="Home" onRefresh={() => qc.invalidateQueries({ queryKey: ['dashboard'] })}>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: -8, marginBottom: 12 }}>
        <T v="small" color={colors.muted} style={{ flex: 1 }}>{session?.tenant.name}</T>
        <LinkText label={unread > 0 ? `Notifications (${unread})` : 'Notifications'} onPress={() => router.push('/notifications')} />
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {can('invoice.create') && <Button label="New bill" variant="primary" flex onPress={() => router.push('/invoices/new')} />}
        {can('payment.create') && <Button label="Payment" flex onPress={() => router.push('/payments/new')} />}
        {can('product.read') && <Button label="Scan" onPress={() => setScanning(true)} />}
      </View>

      {can('order.create') && <Button label="New order for the warehouse" style={{ marginTop: 8 }} onPress={() => router.push('/orders/new')} />}
      {!canReport ? (
        <Card style={{ marginTop: 16 }}><EmptyState title="Business summaries need the reports permission." /></Card>
      ) : q.isLoading ? (
        <Loading />
      ) : q.isError ? (
        <Card style={{ marginTop: 16 }}><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card>
      ) : d ? (
        <>
          <View style={{ gap: 8, marginTop: 16 }}>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Stat label="Receivable" value={money(d.totalReceivable)} sub="All customers" onPress={() => router.push('/reports/outstanding')} />
              <Stat
                label="Overdue" value={money(d.overdueReceivable)} tone={num(d.overdueReceivable) > 0 ? 'danger' : 'default'}
                sub={d.invoicesDueToday ? `${d.invoicesDueToday} due today` : 'Past due date'}
                onPress={() => router.push({ pathname: '/(tabs)/bills', params: { overdue: '1' } })}
              />
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Stat label="Cheques in hand" value={money(d.chequesInHandAmount)} sub={`${d.chequesInHandCount} not cleared`} onPress={() => router.push('/payments/cheques')} />
              <Stat label="Low stock" value={String(d.lowStockCount)} tone={d.lowStockCount > 0 ? 'warn' : 'default'} sub={d.lowStockCount === 1 ? 'product below alert' : 'products below alert'} onPress={() => router.push({ pathname: '/(tabs)/stock', params: { low: '1' } })} />
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Stat label="Collected today" value={money(d.todayCollections)} onPress={() => router.push('/payments')} />
              <Stat label="Collected this month" value={money(d.monthCollections)} onPress={() => router.push('/payments')} />
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Stat label="Sales today" value={money(d.todaySales)} />
              <Stat label="Sales this month" value={money(d.monthSales)} onPress={() => router.push('/(tabs)/bills')} />
            </View>
          </View>

          <SectionTitle right={<LinkText label="View all" onPress={() => router.push('/(tabs)/bills')} />}>Recent bills</SectionTitle>
          <Card>
            {d.recentInvoices.length === 0 ? (
              <EmptyState title="No bills yet." action={can('invoice.create') ? <Button label="New bill" variant="primary" onPress={() => router.push('/invoices/new')} /> : undefined} />
            ) : d.recentInvoices.map((i, idx, arr) => (
              <Row
                key={i.id}
                title={i.customerName}
                subtitle={`${i.number ?? 'Draft'} · ${date(i.invoiceDate)}`}
                right={<Money value={i.grandTotal} weight="medium" />}
                badge={<BillBadge status={i.status} paymentStatus={i.paymentStatus} daysOverdue={i.daysOverdue} />}
                last={idx === arr.length - 1}
                onPress={() => router.push(`/invoices/${i.id}`)}
              />
            ))}
          </Card>

          <SectionTitle right={<LinkText label="View all" onPress={() => router.push('/payments')} />}>Recent payments</SectionTitle>
          <Card>
            {d.recentPayments.length === 0 ? (
              <EmptyState title="No payments recorded yet." action={can('payment.create') ? <Button label="Record payment" variant="primary" onPress={() => router.push('/payments/new')} /> : undefined} />
            ) : d.recentPayments.map((p, idx, arr) => (
              <Row
                key={p.id}
                title={p.customerName}
                subtitle={`${p.number} · ${date(p.paymentDate)} · ${METHOD_LABELS[p.method] ?? p.method}`}
                right={<Money value={p.amount} weight="medium" />}
                badge={p.status !== 'RECORDED' || (p.chequeStatus && p.chequeStatus !== 'CLEARED') ? <PaymentStateBadge p={p} /> : undefined}
                last={idx === arr.length - 1}
                onPress={() => router.push(`/payments/${p.id}`)}
              />
            ))}
          </Card>
        </>
      ) : null}

      <ScannerModal
        open={scanning}
        onClose={() => setScanning(false)}
        onCode={async (code) => {
          if (looksLikeSticker(code)) { router.push(`/stickers/${encodeURIComponent(parseStickerCode(code))}`); return { ok: true, message: 'Opening sticker' }; }
          try {
            const p = await productsApi.byCode(code);
            router.push(`/products/${p.id}`);
            return { ok: true, message: `Found ${p.name}` };
          } catch (e) {
            return { ok: false, message: e instanceof ApiError && e.status === 404 ? `No product with code "${code}"` : errorMessage(e) };
          }
        }}
      />
    </Screen>
  );
}
