import { useQuery } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { MovementsList } from '../../components/movements';
import { EditProductSheet } from '../../components/product-edit';
import { StockAdjustSheet } from '../../components/stock-adjust';
import { Badge, Button, Card, ErrorState, KV, Loading, Row, Screen, SectionTitle, T } from '../../components/ui';
import { inventoryApi, productsApi } from '../../lib/api/endpoints';
import { useAuth, useFeatures } from '../../lib/auth';
import { amount, money, num, qty } from '../../lib/format';
import { colors } from '../../lib/theme';

export default function ProductDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { can } = useAuth();
  const { gst } = useFeatures();
  const [editing, setEditing] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const [showMoves, setShowMoves] = useState(false);
  const q = useQuery({ queryKey: ['product', id], queryFn: () => productsApi.get(id) });
  const sq = useQuery({
    queryKey: ['stock', 'product', id, q.data?.sku],
    queryFn: () => inventoryApi.stock({ search: q.data!.sku, pageSize: 10 }),
    enabled: !!q.data && can('inventory.read'),
  });
  if (q.isLoading) return <Screen><Loading /></Screen>;
  if (q.isError) return <Screen><Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card></Screen>;
  const p = q.data!;
  const stock = sq.data?.items.find((r) => r.productId === p.id);
  const base = p.units.find((u) => u.isBase) ?? p.units[0];

  if (showMoves) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <Stack.Screen options={{ title: 'Stock movements' }} />
        <MovementsList productId={p.id} header={<View style={{ paddingVertical: 12 }}><Button label="Back to product" onPress={() => setShowMoves(false)} /></View>} />
      </View>
    );
  }

  return (
    <Screen onRefresh={async () => { await Promise.all([q.refetch(), sq.refetch()]); }}
      footer={can('inventory.adjust') ? <Button label="Adjust stock" variant="primary" onPress={() => setAdjusting(true)} /> : undefined}>
      <Stack.Screen options={{ title: p.name }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <T v="small" color={colors.muted}>{p.sku}</T>
        {!p.isActive && <Badge>Inactive</Badge>}
      </View>

      {can('inventory.read') && (
        <Card padded style={{ marginTop: 12 }}>
          <T v="caption" color={colors.muted}>In warehouse</T>
          <T v="title" num color={stock?.isLowStock ? colors.danger : colors.text}>{sq.isLoading ? '...' : stock ? `${qty(stock.physicalQty)} ${stock.baseUnit}` : 'No stock recorded'}</T>
          {stock && (
            <View style={{ marginTop: 8 }}>
              <KV label="Reserved" value={qty(stock.reservedQty)} />
              <KV label="Available" value={qty(stock.availableQty)} />
              {stock.isLowStock && <T v="small" color={colors.danger} style={{ marginTop: 4 }}>Below the low stock level</T>}
            </View>
          )}
        </Card>
      )}

      <SectionTitle right={can('product.update') ? <Button label="Edit" small onPress={() => setEditing(true)} /> : undefined}>Details</SectionTitle>
      <Card padded>
        <KV label="Category" value={p.category?.name ?? 'None'} />
        <KV label="Brand" value={p.brand?.name ?? 'None'} />
        {gst && <KV label="HSN" value={p.hsnCode ?? 'Not set'} />}
        {gst && <KV label="GST" value={`${Number(p.taxRate)}%`} />}
        <KV label="Low stock alert" value={p.lowStockThreshold ? qty(p.lowStockThreshold) : 'Off'} />
        <KV label="Barcodes" value={p.barcodes.join(', ') || 'None'} />
        {p.description ? <T v="small" color={colors.text2} style={{ marginTop: 6 }}>{p.description}</T> : null}
      </Card>

      <SectionTitle>Units and prices</SectionTitle>
      <Card>
        {p.units.map((u, i) => (
          <Row key={u.unitId} title={`${u.unitCode}${u.isBase ? ' (base)' : ''}`} subtitle={u.isBase ? undefined : `${qty(u.conversionFactor)} base units`}
            right={<T weight="medium" num>{money(u.sellingPrice)}</T>} last={i === p.units.length - 1} />
        ))}
      </Card>
      {base ? <T v="caption" color={colors.muted} style={{ marginTop: 6 }}>{`Base unit price ${amount(base.sellingPrice)}. Unit conversions cannot be changed after creation.`}</T> : null}

      {can('inventory.read') && <View style={{ marginTop: 16 }}><Button label="Stock movements" onPress={() => setShowMoves(true)} /></View>}

      {editing && <EditProductSheet p={p} open onClose={() => setEditing(false)} />}
      <StockAdjustSheet productId={p.id} productName={p.name} open={adjusting} onClose={() => setAdjusting(false)} />
    </Screen>
  );
}
