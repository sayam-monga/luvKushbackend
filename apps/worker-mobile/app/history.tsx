import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { CircleCheckBig, Receipt } from 'lucide-react-native';
import { FlatList, RefreshControl, View } from 'react-native';
import { Banner, Empty, IconDot, T, TopBar } from '../components/ui';
import { errorMessage } from '../lib/api/client';
import { ordersApi } from '../lib/api/endpoints';
import { dateTime, shortNumber } from '../lib/format';
import { useT } from '../lib/settings';
import { colors, hairline } from '../lib/theme';

/** Orders this worker finished: green tick when ready, receipt when the owner has billed it. */
export default function History() {
  const router = useRouter();
  const t = useT();
  const q = useQuery({ queryKey: ['orders', 'mine'], queryFn: ordersApi.mine });
  const items = q.data?.items ?? [];
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <TopBar title={t('history.title')} onBack={() => router.back()} />
      {q.error && !q.data ? <View style={{ padding: 16 }}><Banner tone="error" title={errorMessage(q.error)} /></View> : null}
      <FlatList
        data={items} keyExtractor={(o) => o.id} contentContainerStyle={{ padding: 16, gap: 10, flexGrow: 1 }}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { void q.refetch(); }} tintColor={colors.accent} />}
        renderItem={({ item: o }) => {
          const billed = o.status === 'INVOICED';
          return (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderRadius: 16, backgroundColor: colors.surface, borderWidth: hairline, borderColor: colors.border }}>
              <IconDot color={billed ? colors.receive : colors.ok} size={52}>{billed ? <Receipt size={28} color={colors.white} /> : <CircleCheckBig size={30} color={colors.white} />}</IconDot>
              <View style={{ flex: 1, gap: 2 }}>
                <T weight="bold" numberOfLines={1} style={{ fontSize: 19 }}>{o.customerName}</T>
                <T color={colors.muted}>{dateTime(o.createdAt)}  ·  {billed ? t('history.billed') : t('history.ready')}</T>
              </View>
              <T weight="bold" style={{ fontSize: 28 }}>{shortNumber(o.number)}</T>
            </View>
          );
        }}
        ListEmptyComponent={q.isLoading ? <View /> : <Empty title={t('history.empty')} />}
      />
    </View>
  );
}
