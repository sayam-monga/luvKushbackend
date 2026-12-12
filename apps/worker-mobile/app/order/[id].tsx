import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Banner, Button, card, Centered, Sheet, T, Tag } from '../../components/ui';
import { ApiError, errorMessage } from '../../lib/api/client';
import { ordersApi } from '../../lib/api/endpoints';
import { useAuth } from '../../lib/auth';
import { ago } from '../../lib/format';
import { lineState, packedText, qty } from '../../lib/packing';
import { useLang, useT } from '../../lib/settings';
import { colors } from '../../lib/theme';

export default function OrderDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const insets = useSafeAreaInsets();
  const { session } = useAuth();
  const t = useT();
  const [lang] = useLang();
  const [confirmTake, setConfirmTake] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const q = useQuery({ queryKey: ['orders', 'detail', id], queryFn: () => ordersApi.get(id) });
  const o = q.data;

  const start = useMutation({
    mutationFn: (takeover: boolean) => ordersApi.start(id, takeover),
    onSuccess: (view) => { qc.setQueryData(['orders', 'detail', id], view); void qc.invalidateQueries({ queryKey: ['orders', 'queue'] }); router.replace(`/pack/${id}`); },
    onError: (e) => { setConfirmTake(false); if (e instanceof ApiError && e.code === 'ORDER_BEING_PACKED') setConfirmTake(true); else setError(errorMessage(e)); void q.refetch(); },
  });

  if (q.isLoading) return <Centered><T color={colors.muted}>{t('misc.loading')}</T></Centered>;
  if (!o) return <Centered><Banner tone="error" title={q.error ? errorMessage(q.error) : 'Order not found'} /><Button label={t('pack.back')} onPress={() => router.back()} /></Centered>;

  const mine = o.picker?.id === session?.user.id;
  const others = o.status === 'PICKING' && !mine;
  const open = o.status === 'PENDING' || o.status === 'PICKING';

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen options={{ title: o.number }} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }} refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { void q.refetch(); }} />}>
        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            {o.isUrgent ? <Tag label={t('orders.urgent')} tone="urgent" /> : null}
            {o.status === 'CANCELLED' ? <Tag label={t('pack.cancelled')} tone="danger" /> : null}
            {o.status === 'READY' || o.status === 'INVOICED' ? <Tag label={t('history.ready')} tone="accent" /> : null}
          </View>
          <T v="title">{o.customerName}</T>
          <T color={colors.muted}>{ago(o.createdAt, Date.now(), lang)}</T>
        </View>
        {others ? <Banner tone="info" title={t('orders.packingBy', { name: o.picker?.name ?? '' })} /> : null}
        {o.status === 'CANCELLED' ? <Banner tone="error" title={t('pack.cancelled')} message={o.cancelReason ?? undefined} /> : null}
        {o.notes ? <View style={[card, { padding: 14, gap: 4, backgroundColor: colors.urgentSoft, borderColor: colors.urgentBorder }]}><T v="label" color={colors.urgent}>{t('pack.notes')}</T><T>{o.notes}</T></View> : null}
        <View style={[card, { overflow: 'hidden' }]}>
          {o.items.map((i, idx) => (
            <View key={i.id} style={{ padding: 14, gap: 2, borderTopWidth: idx ? 1 : 0, borderTopColor: colors.border }}>
              <T weight="semibold">{i.description}</T>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <T v="small" color={colors.muted}>{i.sku}</T>
                <T weight="semibold">{o.status === 'PENDING' ? `${qty(i.baseQuantity)} ${i.baseUnit}` : packedText(i)}</T>
              </View>
              {lineState(i) === 'short' ? <T v="small" color={colors.urgent} weight="semibold">Short: {i.shortReason}</T> : null}
            </View>
          ))}
        </View>
        {error ? <Banner tone="error" title={error} /> : null}
      </ScrollView>
      {open ? (
        <View style={{ padding: 16, paddingBottom: Math.max(insets.bottom, 16), backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border }}>
          {others ? <Button label={t('orders.takeOver')} variant="urgent" size="xl" onPress={() => setConfirmTake(true)} />
            : <Button label={mine ? t('orders.continue') : t('orders.start')} variant="primary" size="xl" loading={start.isPending} onPress={() => start.mutate(false)} />}
        </View>
      ) : null}
      <Sheet open={confirmTake} onClose={() => setConfirmTake(false)} title={t('orders.takeOverTitle', { name: o.picker?.name ?? '' })}>
        <T v="h2" weight="regular" color={colors.text2}>{t('orders.takeOverBody')}</T>
        <Button label={t('orders.takeOver')} variant="urgent" size="xl" loading={start.isPending} onPress={() => start.mutate(true)} />
        <Button label={t('orders.cancel')} size="xl" onPress={() => setConfirmTake(false)} />
      </Sheet>
    </View>
  );
}
