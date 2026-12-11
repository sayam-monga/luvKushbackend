import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { PagedList } from '../../components/list';
import { ScannerModal } from '../../components/scanner';
import { Badge, Button, Check, Row, Screen, SearchInput, Segmented, T } from '../../components/ui';
import { MovementsList } from '../../components/movements';
import { inventoryApi, productsApi } from '../../lib/api/endpoints';
import { ApiError, errorMessage } from '../../lib/api/errors';
import { useAuth } from '../../lib/auth';
import { qty } from '../../lib/format';
import { useDebounce } from '../../lib/hooks/use-debounce';
import { usePaged } from '../../lib/hooks/use-paged';
import { looksLikeSticker, parseStickerCode } from '../../lib/stickers';
import { colors } from '../../lib/theme';

export default function StockScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ low?: string }>();
  const { can } = useAuth();
  const [tab, setTab] = useState<'stock' | 'movements'>('stock');
  const [search, setSearch] = useState('');
  const [low, setLow] = useState(params.low === '1');
  const [scanning, setScanning] = useState(false);
  useEffect(() => { setLow(params.low === '1'); }, [params.low]);
  const s = useDebounce(search.trim());
  const canRead = can('inventory.read');
  const q = usePaged(['stock', 'list', s, low], (page, pageSize) => inventoryApi.stock({ search: s || undefined, lowStockOnly: low || undefined, page, pageSize }), canRead);

  return (
    <Screen
      title="Stock"
      scroll={false}
      right={(
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {canRead && <Button label="Stickers" small onPress={() => router.push('/stickers')} />}
          {can('product.create') && <Button label="New product" variant="primary" small onPress={() => router.push('/products/new')} />}
        </View>
      )}
    >
      {!canRead ? (
        <View style={{ padding: 16 }}><T color={colors.text2}>Stock levels need the inventory permission.</T></View>
      ) : tab === 'movements' ? (
        <MovementsList header={<View style={{ paddingBottom: 12 }}><Segmented value={tab} onChange={setTab} options={[{ value: 'stock', label: 'Stock levels' }, { value: 'movements', label: 'Movements' }]} /></View>} />
      ) : (
        <PagedList
          q={q}
          keyExtractor={(r) => `${r.productId}-${r.warehouseId}`}
          header={
            <View style={{ gap: 10, paddingBottom: 12 }}>
              <Segmented value={tab} onChange={setTab} options={[{ value: 'stock', label: 'Stock levels' }, { value: 'movements', label: 'Movements' }]} />
              <SearchInput value={search} onChangeText={setSearch} placeholder="Product name or SKU" onScan={() => setScanning(true)} />
              <Check checked={low} onChange={setLow} label="Low stock only" />
            </View>
          }
          empty={<View style={{ padding: 28, alignItems: 'center' }}><T color={colors.text2} align="center">{low ? 'Nothing is low on stock.' : s ? 'No products match.' : 'No stock recorded yet.'}</T></View>}
          renderItem={(r) => (
            <Row
              title={r.productName}
              subtitle={r.sku}
              right={<T weight="semibold" num color={r.isLowStock ? colors.danger : colors.text}>{`${qty(r.availableQty)} ${r.baseUnit}`}</T>}
              rightSub={r.isLowStock ? <Badge tone="red">Low</Badge> : Number(r.reservedQty) ? <T v="caption" num color={colors.muted}>{`${qty(r.reservedQty)} reserved`}</T> : undefined}
              chevron
              onPress={() => router.push(`/products/${r.productId}`)}
            />
          )}
        />
      )}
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
