import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Badge, Card, Check, EmptyState, ErrorState, Loading, Row, Screen, SearchInput, T } from '../../components/ui';
import { qrApi } from '../../lib/api/endpoints';
import { useAuth } from '../../lib/auth';
import { useDebounce } from '../../lib/hooks/use-debounce';
import { reconRowView } from '../../lib/stickers';
import { colors } from '../../lib/theme';

/** Per product: what is on the shelf, what has a sticker, what is committed to orders, and what is still to label. */
export default function ReconciliationScreen() {
  const router = useRouter();
  const { can } = useAuth();
  const [search, setSearch] = useState('');
  const [only, setOnly] = useState(true);
  const s = useDebounce(search.trim());
  const q = useQuery({ queryKey: ['recon', s, only], queryFn: () => qrApi.reconciliation({ search: s || undefined, onlyUnstickered: only }) });
  const canLabel = can('inventory.add');

  return (
    <Screen onRefresh={() => q.refetch()}>
      <View style={{ gap: 10, marginBottom: 12 }}>
        <SearchInput value={search} onChangeText={setSearch} placeholder="Product name or SKU" />
        <Check checked={only} onChange={setOnly} label="Only unlabelled" />
      </View>
      {q.isLoading ? <Loading /> : q.isError ? <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card> : (
        <Card>
          {q.data!.length === 0 ? <EmptyState title={only ? 'Everything in stock is labelled.' : 'No products match.'} /> : q.data!.map((r, i, a) => {
            const v = reconRowView(r);
            return (
              <Row key={r.productId}
                title={r.productName}
                subtitle={<><T v="small" color={colors.muted} numberOfLines={1}>{r.sku}</T><T v="small" color={colors.text2} num numberOfLines={2}>{v.summary}</T></>}
                right={v.done ? <Badge tone="green">Labelled</Badge> : <T weight="semibold" num color={colors.warn}>{v.toLabel}</T>}
                rightSub={v.done ? undefined : <T v="caption" color={colors.muted}>to label</T>}
                chevron={canLabel && !v.done}
                last={i === a.length - 1}
                onPress={canLabel && !v.done ? () => router.push(`/stickers/label?mode=TAG_EXISTING&productId=${r.productId}`) : undefined} />
            );
          })}
        </Card>
      )}
    </Screen>
  );
}
