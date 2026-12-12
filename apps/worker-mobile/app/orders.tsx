import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { OrderSummary } from '@wholesaleos/contracts';
import { useRouter } from 'expo-router';
import { Clock, Package, Play, Siren, UserRound } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, View } from 'react-native';
import { Banner, Button, Empty, Sheet, T, TopBar } from '../components/ui';
import { ApiError, errorMessage } from '../lib/api/client';
import { ordersApi } from '../lib/api/endpoints';
import { useAuth } from '../lib/auth';
import { ago, shortNumber } from '../lib/format';
import { useLang, useT } from '../lib/settings';
import { feedback } from '../lib/sound';
import { colors, hairline } from '../lib/theme';

export function OrderCard({ o, me, busy, onPress }: { o: OrderSummary; me?: string; busy?: boolean; onPress: () => void }) {
  const t = useT();
  const [lang] = useLang();
  const packing = o.status === 'PICKING';
  const mine = packing && !!me && o.picker === me;
  const side = o.isUrgent ? colors.urgentStrong : packing ? colors.receive : colors.accent;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${o.number}, ${o.customerName}`} onPress={onPress} disabled={busy}
      style={({ pressed }) => ({ flexDirection: 'row', borderRadius: 18, overflow: 'hidden', backgroundColor: pressed ? colors.pressed : o.isUrgent ? colors.urgentSoft : colors.surface, borderWidth: o.isUrgent ? 2 : hairline, borderColor: o.isUrgent ? colors.urgentStrong : colors.border, minHeight: 120 })}>
      <View style={{ width: 92, backgroundColor: side, alignItems: 'center', justifyContent: 'center', padding: 6 }}>
        {o.isUrgent ? <Siren size={28} color={colors.white} /> : null}
        <T weight="bold" color={colors.white} fit style={{ fontSize: 36, lineHeight: 42 }}>{shortNumber(o.number)}</T>
      </View>
      <View style={{ flex: 1, padding: 14, gap: 8, justifyContent: 'center' }}>
        {o.isUrgent ? <T v="label" weight="bold" color={colors.urgent} style={{ fontSize: 15 }}>{t('orders.urgent')}</T> : null}
        <T weight="bold" numberOfLines={2} style={{ fontSize: 20, lineHeight: 26 }}>{o.customerName}</T>
        <View style={{ flexDirection: 'row', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Package size={22} color={colors.text2} />
            <T weight="semibold">{o.itemsTotal === 1 ? t('orders.item') : t('orders.items', { n: o.itemsTotal })}</T>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Clock size={20} color={colors.muted} />
            <T color={colors.muted}>{ago(o.createdAt, Date.now(), lang)}</T>
          </View>
        </View>
        {packing ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <UserRound size={20} color={colors.receive} />
            <T v="small" weight="bold" color={colors.receive} numberOfLines={1}>{mine ? t('orders.packingMe') : t('orders.packingBy', { name: o.picker ?? '' })}</T>
            <T v="small" weight="bold" color={colors.receive}>  {o.itemsPicked}/{o.itemsTotal}</T>
          </View>
        ) : null}
      </View>
      <View style={{ width: 64, alignItems: 'center', justifyContent: 'center' }}>
        {busy ? <ActivityIndicator color={side} /> : <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: side, alignItems: 'center', justifyContent: 'center' }}><Play size={24} color={colors.white} fill={colors.white} /></View>}
      </View>
    </Pressable>
  );
}

/**
 * Orders waiting to be packed, oldest and urgent first (server order). One tap starts packing:
 * no detail page in between. If someone else holds the order, a sheet asks before taking it.
 */
export default function Orders() {
  const router = useRouter();
  const qc = useQueryClient();
  const t = useT();
  const { session } = useAuth();
  const q = useQuery({ queryKey: ['orders', 'queue'], queryFn: ordersApi.queue, refetchInterval: 60_000 });
  // Age labels ("12 min ago") tick without refetching
  const [, tick] = useState(0);
  useEffect(() => { const i = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(i); }, []);
  const [takeOver, setTakeOver] = useState<OrderSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  const start = useMutation({
    mutationFn: ({ id, takeover }: { id: string; takeover: boolean }) => ordersApi.start(id, takeover),
    onSuccess: (view, { id }) => {
      qc.setQueryData(['orders', 'detail', id], view);
      void qc.invalidateQueries({ queryKey: ['orders', 'queue'] });
      setTakeOver(null);
      router.push(`/pack/${id}`);
    },
    onError: (e, { id }) => {
      const o = q.data?.items.find((x) => x.id === id) ?? null;
      if (e instanceof ApiError && e.code === 'ORDER_BEING_PACKED' && o) { setTakeOver(o); return; }
      feedback.error();
      setError(errorMessage(e));
      void q.refetch();
    },
  });

  const open = (o: OrderSummary) => {
    setError(null);
    // Already mine: carry on without asking the server to start again
    if (o.status === 'PICKING' && o.picker === session?.user.name) { router.push(`/pack/${o.id}`); return; }
    start.mutate({ id: o.id, takeover: false });
  };

  const items = q.data?.items ?? [];
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <TopBar title={t('orders.title')} onBack={() => router.back()} />
      {q.error && !q.data ? <View style={{ padding: 16 }}><Banner tone="error" title={errorMessage(q.error)} /></View> : null}
      {error ? <Pressable onPress={() => setError(null)} style={{ paddingHorizontal: 16, paddingTop: 12 }}><Banner tone="error" title={error} /></Pressable> : null}
      <FlatList
        data={items} keyExtractor={(o) => o.id}
        contentContainerStyle={{ padding: 16, gap: 14, flexGrow: 1 }}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { void q.refetch(); }} tintColor={colors.accent} />}
        renderItem={({ item }) => <OrderCard o={item} me={session?.user.name} busy={start.isPending && start.variables?.id === item.id} onPress={() => open(item)} />}
        ListEmptyComponent={q.isLoading ? <View style={{ padding: 48 }}><ActivityIndicator size="large" color={colors.accent} /></View> : <Empty title={t('orders.empty')} hint={t('orders.emptyHint')} />}
      />
      <Sheet open={!!takeOver} onClose={() => setTakeOver(null)} title={t('orders.takeOverTitle', { name: takeOver?.picker ?? '' })}>
        <T v="h2" weight="regular" color={colors.text2}>{t('orders.takeOverBody')}</T>
        <Button label={t('orders.takeOver')} variant="urgent" size="xl" loading={start.isPending} onPress={() => { if (takeOver) start.mutate({ id: takeOver.id, takeover: true }); }} />
        <Button label={t('orders.cancel')} size="xl" onPress={() => setTakeOver(null)} />
      </Sheet>
    </View>
  );
}
