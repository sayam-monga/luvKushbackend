import { useQueries } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PaymentActions } from '../../components/payment-actions';
import { ChequeStatusBadge } from '../../components/status';
import { Badge, Card, EmptyState, ErrorState, Loading, Money, T } from '../../components/ui';
import { paymentsApi } from '../../lib/api/endpoints';
import { date, money, todayIso } from '../../lib/format';
import { colors } from '../../lib/theme';


// Max page size the API allows; a distributor rarely holds more than 100 uncleared cheques per status
const MAX_PAGE = 100;

export default function ChequesInHandScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [inHand, deposited] = useQueries({
    queries: (['IN_HAND', 'DEPOSITED'] as const).map((cs) => ({
      queryKey: ['payments', 'cheques', cs],
      queryFn: () => paymentsApi.list({ chequeStatus: cs, pageSize: MAX_PAGE }),
    })),
  });
  const loading = inHand.isLoading || deposited.isLoading;
  const error = inHand.error ?? deposited.error;
  const rows = [...(inHand.data?.items ?? []), ...(deposited.data?.items ?? [])]
    .filter((p) => p.status === 'RECORDED')
    .sort((a, b) => (a.chequeDate ?? a.paymentDate).localeCompare(b.chequeDate ?? b.paymentDate));
  const total = rows.reduce((s, p) => s + Number(p.amount), 0); // display-only sum of server amounts
  const today = todayIso();
  const refresh = () => { void inHand.refetch(); void deposited.refetch(); };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 24 }}
      refreshControl={<RefreshControl refreshing={inHand.isRefetching || deposited.isRefetching} onRefresh={refresh} tintColor={colors.accent} />}
    >
      {rows.length > 0 && <T v="small" color={colors.muted} style={{ marginBottom: 12 }}>{`${rows.length} cheque${rows.length === 1 ? '' : 's'} not yet cleared · ${money(total)}`}</T>}
      {loading ? <Loading /> : error ? <Card><ErrorState error={error} onRetry={refresh} /></Card> : rows.length === 0 ? (
        <Card><EmptyState title="No cheques waiting. Cheques you record appear here until they clear or bounce." /></Card>
      ) : rows.map((p) => {
        const postDated = !!p.chequeDate && p.chequeDate.slice(0, 10) > today;
        return (
          <Card key={p.id} padded style={{ marginBottom: 10 }}>
            <Pressable onPress={() => router.push(`/payments/${p.id}`)} accessibilityRole="button">
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <View style={{ flex: 1, paddingRight: 12 }}>
                  <T weight="medium">{p.customerName}</T>
                  <T v="small" color={colors.muted}>{`Cheque ${p.reference ?? ''}${p.bankName ? ` · ${p.bankName}` : ''}`}</T>
                  <T v="small" color={colors.muted}>{`Dated ${date(p.chequeDate ?? p.paymentDate)}${p.depositedOn ? ` · deposited ${date(p.depositedOn)}` : ''}`}</T>
                </View>
                <Money value={p.amount} weight="semibold" />
              </View>
              <View style={{ flexDirection: 'row', gap: 6, marginTop: 8 }}>
                <ChequeStatusBadge status={p.chequeStatus} />
                {postDated && <Badge tone="amber">Post-dated</Badge>}
              </View>
            </Pressable>
            <View style={{ marginTop: 12 }}><PaymentActions payment={p} compact /></View>
          </Card>
        );
      })}
    </ScrollView>
  );
}
