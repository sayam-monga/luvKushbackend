import { useMutation, useQuery } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import { Check, Minus, Plus, ScanLine, Undo2 } from 'lucide-react-native';
import { useEffect, useReducer, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';
import { ScannerModal } from '../../components/scanner';
import { Banner, Button, card, Input, ScreenTitle, Sheet, T } from '../../components/ui';
import { errorMessage } from '../../lib/api/client';
import { inventoryApi, productsApi, type ProductLite } from '../../lib/api/endpoints';
import { feedback } from '../../lib/sound';
import { canConfirmStock, initialStockIn, stockInReducer, type StockProduct } from '../../lib/stockin';
import { colors, radius } from '../../lib/theme';

const toStockProduct = (p: ProductLite): StockProduct => ({ id: p.id, sku: p.sku, name: p.name, units: p.units });

export default function AddStock() {
  const [s, dispatch] = useReducer(stockInReducer, initialStockIn);
  const sRef = useRef(s); sRef.current = s;
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [scanner, setScanner] = useState<null | 'pick' | 'count'>(null);
  const [confirm, setConfirm] = useState(false);
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState('');
  const [done, setDone] = useState<{ name: string; added: string; physical: string | null; unit: string } | null>(null);
  const keyRef = useRef<string | null>(null);

  useEffect(() => { const t = setTimeout(() => setDebounced(search.trim()), 300); return () => clearTimeout(t); }, [search]);
  const results = useQuery({ queryKey: ['products', 'search', debounced], queryFn: () => productsApi.search(debounced), enabled: debounced.length >= 2 && !s.product });

  const unit = s.product?.units.find((u) => u.unitId === s.unitId);

  const submit = useMutation({
    mutationFn: async () => {
      if (!s.product || !s.unitId) throw new Error('Choose a product');
      // One key per submission: reused if the request is retried after a timeout, so stock is booked once
      keyRef.current ??= Crypto.randomUUID();
      await inventoryApi.addStock(s.product.id, s.unitId, s.count, keyRef.current);
      const stock = await inventoryApi.stock(s.product.sku).catch(() => null);
      const row = stock?.items.find((r) => r.productId === s.product!.id);
      return { name: s.product.name, added: `${s.count} ${unit?.unitCode ?? ''}`, physical: row?.physicalQty ?? null, unit: row?.baseUnit ?? '' };
    },
    onSuccess: (r) => { keyRef.current = null; feedback.success(); setConfirm(false); setDone(r); },
    onError: () => feedback.error(),
  });

  const resolve = async (code: string) => {
    try { return await productsApi.byCode(code); } catch { return null; }
  };

  const onPickCode = async (code: string) => {
    const p = await resolve(code);
    if (!p) { feedback.error(); return { ok: false, title: 'Unknown label', message: 'No product matches this code.' }; }
    feedback.success(); dispatch({ type: 'select_product', product: toStockProduct(p) }); setScanner(null);
    return { ok: true, title: p.name };
  };

  const onCountCode = async (code: string) => {
    const cur = sRef.current;
    const p = await resolve(code);
    if (!p) { feedback.error(); return { ok: false, title: 'Unknown label', message: 'No product matches this code. Nothing counted.' }; }
    if (!cur.product || p.id !== cur.product.id) {
      feedback.error(); dispatch({ type: 'scan', productId: p.id, name: p.name, sku: p.sku });
      return { ok: false, title: `This is ${p.name}`, message: `You are adding ${cur.product?.name}. Not counted.` };
    }
    feedback.success(); dispatch({ type: 'scan', productId: p.id, name: p.name, sku: p.sku });
    return { ok: true, title: `+1 ${unit?.unitCode ?? ''}`, message: `${cur.count + 1} ${unit?.unitCode ?? ''} so far` };
  };

  // ───────────── success ─────────────
  if (done) {
    return (
      <View style={{ flex: 1 }}>
        <ScreenTitle title="Add stock" />
        <View style={{ flex: 1, padding: 24, gap: 16, justifyContent: 'center' }}>
          <View style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center', alignSelf: 'center' }}><Check size={52} color={colors.white} strokeWidth={3} /></View>
          <T v="title" align="center">Stock added</T>
          <T v="h2" weight="regular" align="center" color={colors.text2}>{done.added} of {done.name}</T>
          {done.physical !== null ? (
            <View style={[card, { padding: 20, alignItems: 'center', gap: 4 }]}>
              <T v="label" color={colors.muted}>Stock on hand now</T>
              <T v="display" weight="bold">{Number(done.physical)}</T>
              <T color={colors.muted}>{done.unit}</T>
            </View>
          ) : null}
          <Button label="Add more" variant="primary" size="xl" onPress={() => { setDone(null); dispatch({ type: 'reset' }); setSearch(''); }} />
        </View>
      </View>
    );
  }

  // ───────────── choose product ─────────────
  if (!s.product) {
    return (
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScreenTitle title="Add stock" />
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 14 }}>
          <Button label="Scan package label" variant="primary" size="xl" icon={<ScanLine size={30} color={colors.white} />} onPress={() => setScanner('pick')} />
          <T color={colors.muted} align="center">or find the product</T>
          <Input label="Search by name or SKU" value={search} onChangeText={setSearch} autoCorrect={false} autoCapitalize="none" />
          {results.error ? <Banner tone="error" title={errorMessage(results.error)} /> : null}
          {(results.data?.items ?? []).map((p) => (
            <Pressable key={p.id} accessibilityRole="button" onPress={() => dispatch({ type: 'select_product', product: toStockProduct(p) })}
              style={({ pressed }) => [card, { padding: 16, minHeight: 64, justifyContent: 'center', backgroundColor: pressed ? colors.pressed : colors.surface }]}>
              <T weight="semibold">{p.name}</T>
              <T v="small" color={colors.muted}>{p.sku}</T>
            </Pressable>
          ))}
          {debounced.length >= 2 && results.data && !results.data.items.length ? <T color={colors.muted} align="center">No product found.</T> : null}
        </ScrollView>
        <ScannerModal open={scanner === 'pick'} onClose={() => setScanner(null)} onCode={onPickCode} title="Scan package label" doneLabel="Cancel" />
      </KeyboardAvoidingView>
    );
  }

  // ───────────── counting ─────────────
  return (
    <View style={{ flex: 1 }}>
      <ScreenTitle title="Add stock" />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
        <View style={[card, { padding: 16, gap: 4 }]}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <T v="h2">{s.product.name}</T>
              <T color={colors.muted}>{s.product.sku}</T>
            </View>
            <Button label="Change" onPress={() => dispatch({ type: 'reset' })} style={{ minHeight: 48 }} />
          </View>
        </View>

        {s.warning ? (
          <Banner tone="error" title={`This is ${s.warning.scannedName}`} message={`You are adding ${s.product.name}. That scan was not counted.`} />
        ) : null}

        <View style={{ gap: 8 }}>
          <T weight="semibold" color={colors.text2}>Packages are counted in</T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {s.product.units.map((u) => {
              const on = u.unitId === s.unitId;
              return (
                <Pressable key={u.unitId} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => dispatch({ type: 'set_unit', unitId: u.unitId })}
                  style={{ minHeight: 56, minWidth: 88, paddingHorizontal: 20, borderRadius: radius, borderWidth: 2, borderColor: on ? colors.accent : colors.borderStrong, backgroundColor: on ? colors.accentSoft : colors.surface, justifyContent: 'center', alignItems: 'center' }}>
                  <T weight="bold" color={on ? colors.accent : colors.text}>{u.unitCode}</T>
                  {!u.isBase ? <T v="small" color={colors.muted}>{Number(u.conversionFactor)} each</T> : null}
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={[card, { padding: 16, alignItems: 'center', gap: 4 }]}>
          <T v="label" color={colors.muted}>Counted</T>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', alignSelf: 'stretch' }}>
            <Pressable accessibilityRole="button" accessibilityLabel="Remove one" onPress={() => dispatch({ type: 'dec' })} style={round}><Minus size={32} color={colors.text} /></Pressable>
            <View style={{ alignItems: 'center' }}>
              <T v="display" weight="bold" style={{ fontSize: 72, lineHeight: 78 }}>{s.count}</T>
              <T v="h2" weight="medium" color={colors.text2}>{unit?.unitCode}</T>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Add one" onPress={() => dispatch({ type: 'inc' })} style={round}><Plus size={32} color={colors.text} /></Pressable>
          </View>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
            <Button label="Undo last" icon={<Undo2 size={22} color={colors.text} />} disabled={!s.history.length} onPress={() => dispatch({ type: 'undo' })} />
            <Button label="Type count" onPress={() => { setTyped(String(s.count)); setTyping(true); }} />
          </View>
        </View>
      </ScrollView>

      <View style={{ padding: 16, gap: 10, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border }}>
        <Button label="Scan packages" variant="secondary" icon={<ScanLine size={26} color={colors.text} />} onPress={() => setScanner('count')} />
        <Button label={s.count > 0 ? `Add ${s.count} ${unit?.unitCode} to stock` : 'Add to stock'} variant="primary" size="xl" disabled={!canConfirmStock(s)} onPress={() => setConfirm(true)} />
      </View>

      <ScannerModal open={scanner === 'count'} onClose={() => { setScanner(null); dispatch({ type: 'dismiss_warning' }); }} onCode={onCountCode} title="Scan packages">
        <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
          <T v="display" weight="bold" color={colors.white} style={{ fontSize: 56, lineHeight: 60 }}>{s.count}</T>
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <T v="h2" color={colors.white}>{unit?.unitCode}</T>
            <Button label="Undo" variant="onDark" disabled={!s.history.length} onPress={() => dispatch({ type: 'undo' })} style={{ minHeight: 48 }} />
          </View>
        </View>
      </ScannerModal>

      <Sheet open={typing} onClose={() => setTyping(false)} title="Type count">
        <Input label={`Number of ${unit?.unitCode ?? ''}`} value={typed} keyboardType="number-pad" onChangeText={(t) => setTyped(t.replace(/[^0-9]/g, ''))} autoFocus />
        <Button label="Set count" variant="primary" disabled={typed === ''} onPress={() => { dispatch({ type: 'set_count', count: Number(typed) }); setTyping(false); }} />
      </Sheet>

      <Sheet open={confirm} onClose={() => setConfirm(false)} title="Add to stock?">
        <View style={[card, { padding: 16, gap: 8 }]}>
          <View><T v="label" color={colors.muted}>Product</T><T weight="semibold">{s.product.name}</T><T v="small" color={colors.muted}>{s.product.sku}</T></View>
          <View><T v="label" color={colors.muted}>Quantity</T><T v="title" weight="bold">{s.count} {unit?.unitCode}</T></View>
        </View>
        {submit.error ? <Banner tone="error" title={errorMessage(submit.error)} message="Tap again to retry. It will not be counted twice." /> : null}
        <Button label={`Add ${s.count} ${unit?.unitCode} to stock`} variant="primary" size="xl" loading={submit.isPending} onPress={() => submit.mutate()} />
        <Button label="Cancel" onPress={() => setConfirm(false)} />
      </Sheet>
    </View>
  );
}

const round = { width: 80, height: 80, borderRadius: radius, borderWidth: 2, borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface } as const;
