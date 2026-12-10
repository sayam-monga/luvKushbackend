import { useQuery } from '@tanstack/react-query';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';
import { PaymentActions } from '../../components/payment-actions';
import { PaymentStateBadge } from '../../components/status';
import { Banner, Card, ErrorState, KV, Loading, Money, Row, Screen, SectionTitle, T } from '../../components/ui';
import { paymentsApi } from '../../lib/api/endpoints';
import { amountInWords, date, METHOD_LABELS, num, todayIso } from '../../lib/format';
import { colors } from '../../lib/theme';

export default function PaymentDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const q = useQuery({ queryKey: ['payment', id], queryFn: () => paymentsApi.get(id) });
  if (q.isLoading) return <Screen><Loading /></Screen>;
  if (q.isError) return <Screen><Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card></Screen>;
  const p = q.data!;
  const isCheque = p.method === 'CHEQUE';
  const advance = num(p.unallocatedAmount);
  const postDated = !!p.chequeDate && p.chequeDate.slice(0, 10) > todayIso();

  return (
    <Screen onRefresh={() => q.refetch()}>
      <Stack.Screen options={{ title: p.number }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {(p.status !== 'RECORDED' || p.chequeStatus) && <PaymentStateBadge p={p} />}
        <Pressable onPress={() => router.push(`/customers/${p.customerId}`)} accessibilityRole="link" hitSlop={8}>
          <T weight="medium" color={colors.accent}>{p.customerName}</T>
        </Pressable>
      </View>
      <View style={{ marginTop: 12 }}>
        {p.status !== 'RECORDED' && (
          <Banner tone="red" title={p.status === 'BOUNCED' ? 'Cheque bounced' : 'Payment reversed'}>
            {`${p.reversalReason ?? ''} The amount was added back to the customer's balance.`}
          </Banner>
        )}
      </View>
      <Card padded>
        <Money value={p.amount} v="largeTitle" />
        <T v="caption" color={colors.muted}>{amountInWords(p.amount)}</T>
        <View style={{ marginTop: 14 }}>
          <KV label="Received on" value={date(p.paymentDate)} />
          <KV label="Method" value={METHOD_LABELS[p.method] ?? p.method} />
          {p.reference ? <KV label={isCheque ? 'Cheque no.' : 'Reference'} value={p.reference} /> : null}
          {p.bankName ? <KV label="Bank" value={p.bankName} /> : null}
          {p.chequeDate ? <KV label="Cheque date" value={`${date(p.chequeDate)}${postDated ? ' (post-dated)' : ''}`} /> : null}
          {p.depositedOn ? <KV label="Deposited on" value={date(p.depositedOn)} /> : null}
          {p.clearedOn ? <KV label="Cleared on" value={date(p.clearedOn)} /> : null}
          {p.notes ? <KV label="Note" value={p.notes} /> : null}
        </View>
      </Card>

      <View style={{ marginTop: 16 }}><PaymentActions payment={p} /></View>

      <SectionTitle>Bills paid by this receipt</SectionTitle>
      <Card>
        {p.allocations.length ? p.allocations.map((a, i) => (
          <Row key={a.invoiceId} title={a.invoiceNumber} right={<Money value={a.amount} weight="medium" />} chevron last={i === p.allocations.length - 1} onPress={() => router.push(`/invoices/${a.invoiceId}`)} />
        )) : <View style={{ padding: 16 }}><T color={colors.muted}>Not applied to any bill.</T></View>}
      </Card>
      {advance > 0 && p.status === 'RECORDED' && (
        <T v="small" color={colors.success} style={{ marginTop: 10 }}>Advance with us: <Money value={p.unallocatedAmount} v="small" weight="semibold" color={colors.success} />. It is used automatically against the next bills.</T>
      )}
    </Screen>
  );
}
