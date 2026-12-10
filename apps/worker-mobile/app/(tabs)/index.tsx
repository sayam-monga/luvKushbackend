import { useQuery } from '@tanstack/react-query';
import type { OrderSummary } from '@wholesaleos/contracts';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, Pressable, RefreshControl, View } from 'react-native';
import { Banner, card, Empty, ProgressBar, ScreenTitle, T, Tag } from '../../components/ui';
import { errorMessage } from '../../lib/api/client';
import { ordersApi } from '../../lib/api/endpoints';
import { useAuth } from '../../lib/auth';
import { ago, plural } from '../../lib/format';
import { useRealtime } from '../../lib/realtime';
import { colors } from '../../lib/theme';

export function OrderCard({ o, me, onPress }: { o: OrderSummary; me?: string; onPress: () => void }) {
  const packing = o.status === 'PICKING';
  const mine = packing && !!me && o.picker === me;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Order ${o.number} for ${o.customerName}`} onPress={onPress}
      style={({ pressed }) => [card, { padding: o.isUrgent ? 15 : 16, gap: 10, backgroundColor: pressed ? colors.pressed : colors.surface, borderColor: o.isUrgent ? colors.urgentStrong : colors.border, borderWidth: o.isUrgent ? 2 : 1 }]}>
      {o.isUrgent ? <Tag label="Urgent" tone="urgent" /> : null}
      <T v="h2" numberOfLines={1}>{o.number}</T>
      <T weight="medium" numberOfLines={1}>{o.customerName}</T>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <T color={colors.muted}>{plural(o.itemsTotal, 'item')}</T>
        <T color={colors.muted}>{ago(o.createdAt)}</T>
      </View>
      {packing ? (
        <View style={{ gap: 6 }}>
          <ProgressBar value={o.itemsTotal ? o.itemsPicked / o.itemsTotal : 0} />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <T v="small" weight="semibold" color={colors.accent}>{mine ? 'You are packing' : `Packing: ${o.picker ?? 'someone'}`}</T>
            <T v="small" color={colors.muted}>{o.itemsPicked} of {o.itemsTotal} lines</T>
          </View>
        </View>
      ) : <T v="small" weight="semibold" color={colors.muted}>Waiting to be packed</T>}
    </Pressable>
  );
}

export default function Queue() {
  const router = useRouter();
  const { session } = useAuth();
  const { connected } = useRealtime();
  const q = useQuery({ queryKey: ['orders', 'queue'], queryFn: ordersApi.queue, refetchInterval: 60_000 });
  // Age labels ("12 min ago") tick without refetching
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t); }, []);
  const items = q.data?.items ?? [];

  return (
    <View style={{ flex: 1 }}>
      <ScreenTitle title="Orders" right={<T v="small" weight="semibold" color={connected ? colors.accent : colors.urgent}>{connected ? 'Live' : 'Offline'}</T>} />
      {q.error && !q.data ? <View style={{ paddingHorizontal: 16 }}><Banner tone="error" title={errorMessage(q.error)} /></View> : null}
      <FlatList
        data={items} keyExtractor={(o) => o.id}
        contentContainerStyle={{ padding: 16, gap: 12, flexGrow: 1 }}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { void q.refetch(); }} tintColor={colors.accent} />}
        renderItem={({ item }) => <OrderCard o={item} me={session?.user.name} onPress={() => router.push(`/order/${item.id}`)} />}
        ListEmptyComponent={q.isLoading ? <View /> : <Empty title="No orders to pack" hint="New orders appear here and ring an alarm." />}
      />
    </View>
  );
}
