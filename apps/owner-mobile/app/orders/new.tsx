import { createOrderRequest } from '@wholesaleos/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { CustomerPickerSheet, ProductPickerSheet } from '../../components/pickers';
import { ScannerModal } from '../../components/scanner';
import { Banner, Button, Card, Check, Chips, EmptyState, ErrorBanner, Field, Input, Screen, SectionTitle, T } from '../../components/ui';
import { customersApi, ordersApi, productsApi } from '../../lib/api/endpoints';
import { ApiError, errorMessage } from '../../lib/api/errors';
import type { Customer, Product } from '../../lib/api/types';
import { useFeatures } from '../../lib/auth';
import { haptic } from '../../lib/haptics';
import { useIdempotencyKey } from '../../lib/hooks/use-idempotency-key';
import { addOrIncrement, type LineValues } from '../../lib/invoice-lines';
import { DECIMAL_INPUT } from '../../lib/money';
import { colors, hairline, TOUCH } from '../../lib/theme';

const stepper = { width: TOUCH, height: TOUCH, borderRadius: 8, borderWidth: hairline, borderColor: colors.borderStrong, alignItems: 'center' as const, justifyContent: 'center' as const, backgroundColor: colors.surface };

export default function NewOrderScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { gst } = useFeatures();
  const idem = useIdempotencyKey();
  const params = useLocalSearchParams<{ customerId?: string }>();
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [lines, setLines] = useState<LineValues[]>([]);
  const [urgent, setUrgent] = useState(false);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pickCustomer, setPickCustomer] = useState(false);
  const [pickProduct, setPickProduct] = useState(false);
  const [scanning, setScanning] = useState(false);

  const prefill = useQuery({ queryKey: ['customer', params.customerId], queryFn: () => customersApi.get(params.customerId!), enabled: !!params.customerId });
  useEffect(() => { if (prefill.data && !customer) setCustomer(prefill.data); }, [prefill.data, customer]);

  const add = (p: Product) => setLines((ls) => addOrIncrement(ls, p));
  const patch = (i: number, v: Partial<LineValues>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...v } : l)));
  const bump = (i: number, d: number) => patch(i, { quantity: String(Math.max(0, (Number(lines[i].quantity) || 0) + d)) });

  const send = useMutation({
    mutationFn: () => {
      const body = {
        customerId: customer!.id,
        items: lines.map((l) => ({ productId: l.product.id, unitId: l.unitId, quantity: l.quantity })),
        notes: notes.trim() || undefined,
        isUrgent: urgent,
      };
      const parsed = createOrderRequest.safeParse(body);
      if (!parsed.success) throw new Error(parsed.error.issues.map((i) => i.message).join('. '));
      return ordersApi.create(parsed.data, idem.get());
    },
    onSuccess: (o) => {
      idem.settle(); haptic.success();
      for (const k of ['orders', 'dashboard']) void qc.invalidateQueries({ queryKey: [k] });
      router.replace(`/orders/${o.id}`);
    },
    onError: (e) => idem.settle(e),
  });

  const submit = () => {
    setError(null);
    if (!customer) return setError('Choose a customer.');
    if (!lines.length) return setError('Add at least one item.');
    if (lines.some((l) => !DECIMAL_INPUT.test(l.quantity) || Number(l.quantity) <= 0)) return setError('Every item needs a quantity above 0.');
    send.mutate();
  };

  return (
    <Screen footer={<Button label="Send to warehouse" variant="primary" loading={send.isPending} onPress={submit} />}>
      <SectionTitle first>Customer</SectionTitle>
      <Pressable onPress={() => setPickCustomer(true)} accessibilityRole="button" accessibilityLabel="Choose customer">
        <Card padded style={{ minHeight: TOUCH }}>
          {customer ? (
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <View style={{ flex: 1 }}><T weight="medium">{customer.name}</T><T v="caption" color={colors.muted}>{customer.code}</T></View>
              <T v="small" weight="medium" color={colors.accent}>Change</T>
            </View>
          ) : <T color={colors.accent} weight="medium">Choose customer</T>}
        </Card>
      </Pressable>

      <SectionTitle>Items</SectionTitle>
      <View style={{ flexDirection: 'row', gap: 10, marginBottom: 12 }}>
        <Button label="Add item" variant="primary" flex onPress={() => setPickProduct(true)} />
        <Button label="Scan" flex onPress={() => setScanning(true)} />
      </View>
      {lines.length === 0 ? <Card><EmptyState title="No items yet. Add one, or scan a barcode." /></Card> : lines.map((l, i) => (
        <Card key={`${l.product.id}-${i}`} padded style={{ marginBottom: 10 }}>
          <View style={{ flexDirection: 'row' }}>
            <View style={{ flex: 1 }}><T weight="medium" numberOfLines={2}>{l.product.name}</T><T v="caption" color={colors.muted}>{l.product.sku}</T></View>
            <Pressable onPress={() => setLines((ls) => ls.filter((_, j) => j !== i))} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Remove ${l.product.name}`} style={{ minHeight: 32, justifyContent: 'center' }}>
              <T v="small" weight="medium" color={colors.danger}>Remove</T>
            </Pressable>
          </View>
          {l.product.units.length > 1 && (
            <View style={{ marginTop: 10 }}>
              <Chips value={l.unitId} onChange={(unitId) => patch(i, { unitId })} options={l.product.units.map((u) => ({ value: u.unitId, label: `${u.unitCode}${!u.isBase ? ` (${Number(u.conversionFactor)})` : ''}` }))} />
            </View>
          )}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12 }}>
            <Pressable onPress={() => bump(i, -1)} accessibilityRole="button" accessibilityLabel="Decrease quantity" style={stepper}><T weight="medium">-</T></Pressable>
            <View style={{ flex: 1 }}><Input value={l.quantity} onChangeText={(t) => patch(i, { quantity: t.replace(/[^\d.]/g, '') })} keyboardType="decimal-pad" numeric selectTextOnFocus accessibilityLabel={`Quantity line ${i + 1}`} /></View>
            <Pressable onPress={() => bump(i, 1)} accessibilityRole="button" accessibilityLabel="Increase quantity" style={stepper}><T weight="medium">+</T></Pressable>
          </View>
        </Card>
      ))}

      <View style={{ marginTop: 8 }}>
        <Check checked={urgent} onChange={setUrgent} label="Urgent: the warehouse gets a louder alert" />
        <Field label="Note for the warehouse"><Input value={notes} onChangeText={setNotes} multiline style={{ minHeight: 64, textAlignVertical: 'top' }} accessibilityLabel="Note" /></Field>
      </View>
      <T v="caption" color={colors.muted} style={{ marginBottom: 12 }}>{`Prices are applied from the customer's price list when the order is billed${gst ? ', with GST' : ''}.`}</T>

      {error ? <Banner tone="red">{error}</Banner> : null}
      <ErrorBanner error={send.error} />

      <CustomerPickerSheet open={pickCustomer} onClose={() => setPickCustomer(false)} onSelect={setCustomer} />
      <ProductPickerSheet open={pickProduct} onClose={() => setPickProduct(false)} onSelect={add} gst={gst} />
      <ScannerModal open={scanning} onClose={() => setScanning(false)} continuous title="Scan items"
        onCode={async (code) => {
          try { const p = await productsApi.byCode(code); add(p); return { ok: true, message: `Added ${p.name}` }; }
          catch (e) { return { ok: false, message: e instanceof ApiError && e.status === 404 ? `No product with code "${code}"` : errorMessage(e) }; }
        }} />
    </Screen>
  );
}
