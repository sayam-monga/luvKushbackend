import { useQuery } from '@tanstack/react-query';
import { FlatList, RefreshControl, View } from 'react-native';
import { Banner, card, Empty, ScreenTitle, T, Tag } from '../../components/ui';
import { errorMessage } from '../../lib/api/client';
import { ordersApi } from '../../lib/api/endpoints';
import { dateTime, plural } from '../../lib/format';
import { colors } from '../../lib/theme';

export default function HistoryTab() {
  const q = useQuery({ queryKey: ['orders', 'mine'], queryFn: ordersApi.mine });
  const items = q.data?.items ?? [];
  return (
    <View style={{ flex: 1 }}>
      <ScreenTitle title="History" />
      {q.error && !q.data ? <View style={{ paddingHorizontal: 16 }}><Banner tone="error" title={errorMessage(q.error)} /></View> : null}
      <FlatList
        data={items} keyExtractor={(o) => o.id} contentContainerStyle={{ padding: 16, gap: 10, flexGrow: 1 }}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { void q.refetch(); }} tintColor={colors.accent} />}
        renderItem={({ item: o }) => (
          <View style={[card, { padding: 16, gap: 6 }]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <T v="h2">{o.number}</T>
              <Tag label={o.status === 'INVOICED' ? 'Billed' : 'Ready'} tone={o.status === 'INVOICED' ? 'neutral' : 'accent'} />
            </View>
            <T weight="medium" numberOfLines={1}>{o.customerName}</T>
            <T v="small" color={colors.muted}>{dateTime(o.createdAt)}  ·  {plural(o.itemsTotal, 'item')}</T>
          </View>
        )}
        ListEmptyComponent={q.isLoading ? <View /> : <Empty title="Nothing packed yet" hint="Orders you finish show up here." />}
      />
    </View>
  );
}
