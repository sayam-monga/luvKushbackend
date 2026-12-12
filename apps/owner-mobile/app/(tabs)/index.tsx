import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { OrderStatus } from '@wholesaleos/contracts';
import { useRouter } from 'expo-router';
import {
  AlertTriangle, Banknote, Bell, ChevronRight, ClipboardList, FilePlus2, IndianRupee, Landmark, PackageCheck, PackageSearch, ScanLine, TrendingUp, Truck, Wallet,
} from 'lucide-react-native';
import { type ReactNode, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScannerModal } from '../../components/scanner';
import { BillBadge, PaymentStateBadge } from '../../components/status';
import { ActionTile, Avatar, Button, Card, EmptyState, ErrorState, LinkText, Loading, Money, Row, Screen, SectionTitle, Stat, T } from '../../components/ui';
import { notificationsApi, ordersApi, productsApi, reportsApi } from '../../lib/api/endpoints';
import { ApiError, errorMessage } from '../../lib/api/errors';
import { useAuth } from '../../lib/auth';
import { date, METHOD_LABELS, money, num } from '../../lib/format';
import { looksLikeSticker, parseStickerCode } from '../../lib/stickers';
import { colors, hairline, radius } from '../../lib/theme';

/** Counts of warehouse orders by stage, from the order list's totals (pageSize 1 keeps it cheap). */
function useOrderCount(status: OrderStatus, enabled: boolean) {
  return useQuery({ queryKey: ['orders', 'count', status], queryFn: () => ordersApi.list({ status, pageSize: 1 }), enabled, refetchInterval: 60_000 }).data?.total ?? 0;
}

/**
 * Home, in the order an owner checks things between customers:
 *   1. Big buttons for the four everyday jobs.
 *   2. Money owed, with the overdue part in red.
 *   3. "Needs you": anything that waits on the owner (orders packed and ready to bill, overdue bills, cheques, low stock).
 *   4. Warehouse orders by stage, then today's numbers and the latest bills and payments.
 */
export default function HomeScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const insets = useSafeAreaInsets();
  const { can, session } = useAuth();
  const [scanning, setScanning] = useState(false);
  const canReport = can('report.read');
  const canOrders = can('order.read');
  const unread = useQuery({ queryKey: ['notifications', 'unread'], queryFn: () => notificationsApi.list({ pageSize: 1 }) }).data?.unread ?? 0;
  const q = useQuery({ queryKey: ['dashboard'], queryFn: reportsApi.dashboard, enabled: canReport });
  const waiting = useOrderCount('PENDING', canOrders);
  const packing = useOrderCount('PICKING', canOrders);
  const ready = useOrderCount('READY', canOrders);
  const d = q.data;

  const overdue = d ? num(d.overdueReceivable) : 0;
  const attention: { key: string; icon: ReactNode; title: string; sub: string; tone: 'red' | 'amber' | 'blue' | 'green'; onPress: () => void }[] = [];
  if (ready > 0) attention.push({ key: 'ready', icon: <PackageCheck size={22} color={colors.success} />, title: `${ready} ${ready === 1 ? 'order is' : 'orders are'} packed`, sub: 'Ready to bill', tone: 'green', onPress: () => router.push({ pathname: '/orders', params: { status: 'READY' } }) });
  if (d && overdue > 0) attention.push({ key: 'overdue', icon: <AlertTriangle size={22} color={colors.danger} />, title: `${money(d.overdueReceivable)} overdue`, sub: d.invoicesDueToday ? `${d.invoicesDueToday} more due today` : 'Past due date', tone: 'red', onPress: () => router.push({ pathname: '/(tabs)/bills', params: { overdue: '1' } }) });
  if (d && d.chequesInHandCount > 0) attention.push({ key: 'cheques', icon: <Landmark size={22} color={colors.warn} />, title: `${d.chequesInHandCount} ${d.chequesInHandCount === 1 ? 'cheque' : 'cheques'} not cleared`, sub: money(d.chequesInHandAmount), tone: 'amber', onPress: () => router.push('/payments/cheques') });
  if (d && d.lowStockCount > 0) attention.push({ key: 'low', icon: <PackageSearch size={22} color={colors.info} />, title: `${d.lowStockCount} ${d.lowStockCount === 1 ? 'product is' : 'products are'} running low`, sub: 'Below the stock alert', tone: 'blue', onPress: () => router.push({ pathname: '/(tabs)/stock', params: { low: '1' } }) });
  const toneBg = { red: colors.dangerSoft, amber: colors.warnSoft, blue: colors.infoBg, green: colors.successSoft };

  return (
    <Screen padded={false} onRefresh={() => qc.invalidateQueries({ queryKey: ['dashboard'] }).then(() => qc.invalidateQueries({ queryKey: ['orders', 'count'] }))}>
      {/* Header: business, greeting, notifications bell with count */}
      <View style={{ paddingTop: insets.top + 12, paddingHorizontal: 16, paddingBottom: 16, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1 }}>
          <T v="small" weight="medium" color={colors.muted} numberOfLines={1}>{session?.tenant.name}</T>
          <T v="largeTitle" numberOfLines={1}>Hi, {session?.user.name.split(' ')[0]}</T>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={unread ? `Notifications, ${unread} unread` : 'Notifications'} onPress={() => router.push('/notifications')} hitSlop={6}
          style={({ pressed }) => ({ width: 48, height: 48, borderRadius: 24, backgroundColor: pressed ? colors.pressed : colors.surface, borderWidth: hairline, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' })}>
          <Bell size={24} color={colors.text} />
          {unread > 0 ? (
            <View style={{ position: 'absolute', top: -2, right: -2, minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 5, backgroundColor: colors.danger, alignItems: 'center', justifyContent: 'center' }}>
              <T v="caption" weight="semibold" color={colors.white}>{unread > 99 ? '99+' : String(unread)}</T>
            </View>
          ) : null}
        </Pressable>
      </View>

      <View style={{ paddingHorizontal: 16 }}>
        {/* 1. Everyday jobs */}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {can('invoice.create') ? <ActionTile label="New bill" color={colors.accent} icon={(p) => <FilePlus2 {...p} />} onPress={() => router.push('/invoices/new')} /> : null}
          {can('payment.create') ? <ActionTile label="Got payment" color={colors.success} icon={(p) => <Wallet {...p} />} onPress={() => router.push('/payments/new')} /> : null}
          {can('order.create') ? <ActionTile label="Order to warehouse" color={colors.info} icon={(p) => <Truck {...p} />} onPress={() => router.push('/orders/new')} /> : null}
          {can('product.read') ? <ActionTile label="Scan" color={colors.text} icon={(p) => <ScanLine {...p} />} onPress={() => setScanning(true)} /> : null}
        </View>

        {!canReport ? null : q.isLoading ? <Loading /> : q.isError ? (
          <Card style={{ marginTop: 16 }}><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card>
        ) : d ? (
          <>
            {/* 2. Money owed */}
            <Pressable accessibilityRole="button" onPress={() => router.push('/reports/outstanding')}
              style={({ pressed }) => ({ marginTop: 16, borderRadius: radius + 4, padding: 18, backgroundColor: pressed ? colors.accentPressed : colors.accent, gap: 6 })}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <IndianRupee size={20} color={colors.white} />
                <T weight="medium" color={colors.white} style={{ flex: 1, opacity: 0.9 }}>Customers owe you</T>
                <ChevronRight size={20} color={colors.white} />
              </View>
              <Money value={d.totalReceivable} v="largeTitle" weight="semibold" color={colors.white} style={{ fontSize: 36, lineHeight: 42 }} />
              <View style={{ flexDirection: 'row', gap: 16, flexWrap: 'wrap' }}>
                <T v="small" weight="semibold" color={overdue > 0 ? '#FECACA' : colors.white}>{overdue > 0 ? `${money(d.overdueReceivable)} overdue` : 'Nothing overdue'}</T>
                {num(d.advancesHeld) > 0 ? <T v="small" color={colors.white} style={{ opacity: 0.85 }}>{`${money(d.advancesHeld)} advance held`}</T> : null}
              </View>
            </Pressable>
          </>
        ) : null}

        {/* 3. Needs you */}
        {attention.length ? (
          <>
            <SectionTitle>Needs you</SectionTitle>
            <View style={{ gap: 8 }}>
              {attention.map((a) => (
                <Pressable key={a.key} accessibilityRole="button" accessibilityLabel={`${a.title}. ${a.sub}`} onPress={a.onPress}
                  style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: radius, backgroundColor: pressed ? colors.pressed : colors.surface, borderWidth: hairline, borderColor: colors.border })}>
                  <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: toneBg[a.tone], alignItems: 'center', justifyContent: 'center' }}>{a.icon}</View>
                  <View style={{ flex: 1 }}>
                    <T weight="semibold">{a.title}</T>
                    <T v="small" color={colors.muted}>{a.sub}</T>
                  </View>
                  <ChevronRight size={20} color={colors.faint} />
                </Pressable>
              ))}
            </View>
          </>
        ) : null}

        {/* 4. Warehouse */}
        {canOrders ? (
          <>
            <SectionTitle right={<LinkText label="All orders" onPress={() => router.push('/orders')} />}>Warehouse</SectionTitle>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <OrderStage label="Waiting" count={waiting} color={colors.warn} onPress={() => router.push({ pathname: '/orders', params: { status: 'PENDING' } })} />
              <OrderStage label="Being packed" count={packing} color={colors.info} onPress={() => router.push({ pathname: '/orders', params: { status: 'PICKING' } })} />
              <OrderStage label="Ready to bill" count={ready} color={colors.success} onPress={() => router.push({ pathname: '/orders', params: { status: 'READY' } })} />
            </View>
          </>
        ) : null}

        {canReport && d ? (
          <>
            <SectionTitle>Today</SectionTitle>
            <View style={{ gap: 8 }}>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Stat label="Sales today" value={money(d.todaySales)} icon={(p) => <TrendingUp {...p} />} tone="info" onPress={() => router.push('/(tabs)/bills')} />
                <Stat label="Collected today" value={money(d.todayCollections)} icon={(p) => <Banknote {...p} />} tone="good" onPress={() => router.push('/payments')} />
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Stat label="Sales this month" value={money(d.monthSales)} onPress={() => router.push('/(tabs)/bills')} />
                <Stat label="Collected this month" value={money(d.monthCollections)} onPress={() => router.push('/payments')} />
              </View>
            </View>

            <SectionTitle right={<LinkText label="View all" onPress={() => router.push('/(tabs)/bills')} />}>Recent bills</SectionTitle>
            <Card>
              {d.recentInvoices.length === 0 ? (
                <EmptyState title="No bills yet." action={can('invoice.create') ? <Button label="New bill" variant="primary" onPress={() => router.push('/invoices/new')} /> : undefined} />
              ) : d.recentInvoices.map((i, idx, arr) => (
                <Row
                  key={i.id}
                  leading={<Avatar name={i.customerName} />}
                  title={i.customerName}
                  subtitle={`${i.number ?? 'Draft'} · ${date(i.invoiceDate)}`}
                  right={<Money value={i.grandTotal} weight="semibold" />}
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
                  leading={<Avatar name={p.customerName} />}
                  title={p.customerName}
                  subtitle={`${p.number} · ${date(p.paymentDate)} · ${METHOD_LABELS[p.method] ?? p.method}`}
                  right={<Money value={p.amount} weight="semibold" color={colors.success} />}
                  badge={p.status !== 'RECORDED' || (p.chequeStatus && p.chequeStatus !== 'CLEARED') ? <PaymentStateBadge p={p} /> : undefined}
                  last={idx === arr.length - 1}
                  onPress={() => router.push(`/payments/${p.id}`)}
                />
              ))}
            </Card>
          </>
        ) : !canReport ? (
          <Card style={{ marginTop: 16 }}><EmptyState title="Business summaries need the reports permission." /></Card>
        ) : null}
      </View>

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

/** One warehouse stage: a big count in the stage's colour; tap opens the filtered order list. */
function OrderStage({ label, count, color, onPress }: { label: string; count: number; color: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${count}`} onPress={onPress}
      style={({ pressed }) => ({ flex: 1, minHeight: 96, borderRadius: radius, padding: 12, backgroundColor: pressed ? colors.pressed : colors.surface, borderWidth: hairline, borderColor: colors.border, borderTopWidth: 4, borderTopColor: color, gap: 4 })}>
      <ClipboardList size={18} color={color} />
      <T v="title" weight="semibold" color={count ? color : colors.faint} num>{String(count)}</T>
      <T v="small" weight="medium" color={colors.text2} numberOfLines={2}>{label}</T>
    </Pressable>
  );
}
