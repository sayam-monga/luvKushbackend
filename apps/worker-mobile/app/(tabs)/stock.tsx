import { useQuery } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import { Check, ScanLine } from 'lucide-react-native';
import { useEffect, useReducer, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';
import { PanelCard, QtyAdjust } from '../../components/qty-adjust';
import { ScannerModal, type ScanOutcome } from '../../components/scanner';
import { Banner, Button, card, Input, ScreenTitle, T } from '../../components/ui';
import { ApiError, errorMessage } from '../../lib/api/client';
import { productsApi, qrApi, type ProductLite } from '../../lib/api/endpoints';
import { clampBoxQty, initialReceive, isDefaultQty, MAX_BOX_QTY, parseBoxQty, receiveReducer, receiveTotal, type ReceiveProduct } from '../../lib/receive';
import { qty } from '../../lib/packing';
import { feedback } from '../../lib/sound';
import { colors } from '../../lib/theme';

const toReceiveProduct = (p: ProductLite): ReceiveProduct => ({ id: p.id, sku: p.sku, name: p.name, units: p.units, baseUnit: p.units.find((u) => u.isBase)?.unitCode ?? 'PCS' });

/** Receive goods: choose the product once, then scan one blank sticker per box. */
export default function Receive() {
  const [s, dispatch] = useReducer(receiveReducer, initialReceive);
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [scanner, setScanner] = useState<null | 'pick' | 'sticker'>(null);
  const [outcome, setOutcome] = useState<ScanOutcome | null>(null);
  const [busy, setBusy] = useState(false);
  const [bindError, setBindError] = useState<string | null>(null);
  // One idempotency key per (sticker, quantity) submission: a retry after a lost reply reuses it and books the box once
  const keyRef = useRef<{ code: string; quantity: number; key: string } | null>(null);
  const sRef = useRef(s); sRef.current = s;

  useEffect(() => { const t = setTimeout(() => setDebounced(search.trim()), 300); return () => clearTimeout(t); }, [search]);
  const results = useQuery({ queryKey: ['products', 'search', debounced], queryFn: () => productsApi.search(debounced), enabled: debounced.length >= 2 && !s.product });

  const unit = s.product?.baseUnit ?? '';
  const total = receiveTotal(s.boxes);

  const onPickCode = async (code: string): Promise<ScanOutcome> => {
    try {
      const p = await productsApi.byCode(code);
      feedback.success(); dispatch({ type: 'select_product', product: toReceiveProduct(p) }); setScanner(null);
      return { ok: true, title: p.name };
    } catch { feedback.error(); return { ok: false, title: 'Unknown label', message: 'No product matches this code.' }; }
  };

  const onStickerCode = async (code: string): Promise<ScanOutcome | null> => {
    setBindError(null); setOutcome(null);
    try {
      const v = await qrApi.get(code);
      if (v.status !== 'BLANK') {
        feedback.error();
        const body = v.status === 'VOID' ? { status: 'VOID' } : { productName: v.productName, remainingQty: v.remainingQty };
        return { ok: false, title: 'Sticker already used', message: errorMessage(new ApiError(422, { code: 'QR_ALREADY_USED', ...body })) };
      }
      if (sRef.current.boxes.some((b) => b.code === v.code)) { feedback.error(); return { ok: false, title: 'Already received', message: `${v.code} was already received in this session.` }; }
      dispatch({ type: 'scanned', code: v.code });
      return null;
    } catch (e) {
      feedback.error();
      const c = e instanceof ApiError ? e.code : '';
      return { ok: false, title: c === 'UNKNOWN_QR' ? 'Unknown sticker' : 'Scan failed', message: errorMessage(e) };
    }
  };

  const confirm = async () => {
    const cur = sRef.current;
    if (!cur.product || !cur.pending) return;
    const { code, quantity } = cur.pending;
    if (!keyRef.current || keyRef.current.code !== code || keyRef.current.quantity !== quantity) keyRef.current = { code, quantity, key: Crypto.randomUUID() };
    setBusy(true); setBindError(null);
    try {
      await qrApi.bind(code, cur.product.id, quantity, keyRef.current.key);
      keyRef.current = null;
      feedback.success();
      dispatch({ type: 'bound', code, quantity });
      setOutcome({ ok: true, title: `${code}  ${qty(quantity)} ${cur.product.baseUnit}`, message: 'Received. Scan the next sticker.' });
    } catch (e) {
      feedback.error();
      setBindError(errorMessage(e));
      // A sticker someone else just used, or a switched-off product, cannot succeed on retry
      if (e instanceof ApiError && ['QR_ALREADY_USED', 'UNKNOWN_QR', 'PRODUCT_INACTIVE'].includes(e.code)) { keyRef.current = null; }
    } finally { setBusy(false); }
  };

  const closeScanner = () => { setScanner(null); setOutcome(null); setBindError(null); dispatch({ type: 'cancel_pending' }); };

  // ───────────── choose product ─────────────
  if (!s.product) {
    return (
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScreenTitle title="Receive stock" />
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 14 }}>
          <T color={colors.text2}>Choose the product first. Then scan one blank sticker for each box.</T>
          <Button label="Scan product label" variant="primary" size="xl" icon={<ScanLine size={30} color={colors.white} />} onPress={() => setScanner('pick')} />
          <T color={colors.muted} align="center">or find the product</T>
          <Input label="Search by name or SKU" value={search} onChangeText={setSearch} autoCorrect={false} autoCapitalize="none" />
          {results.error ? <Banner tone="error" title={errorMessage(results.error)} /> : null}
          {(results.data?.items ?? []).map((p) => (
            <Pressable key={p.id} accessibilityRole="button" onPress={() => dispatch({ type: 'select_product', product: toReceiveProduct(p) })}
              style={({ pressed }) => [card, { padding: 16, minHeight: 64, justifyContent: 'center', backgroundColor: pressed ? colors.pressed : colors.surface }]}>
              <T weight="semibold">{p.name}</T>
              <T v="small" color={colors.muted}>{p.sku}</T>
            </Pressable>
          ))}
          {debounced.length >= 2 && results.data && !results.data.items.length ? <T color={colors.muted} align="center">No product found.</T> : null}
        </ScrollView>
        <ScannerModal open={scanner === 'pick'} onClose={() => setScanner(null)} onCode={onPickCode} title="Scan product label" doneLabel="Cancel" />
      </KeyboardAvoidingView>
    );
  }

  const pending = s.pending;
  const panel = pending ? (
    <PanelCard>
      <View style={{ gap: 2 }}>
        <T v="label" color={colors.muted}>Box {pending.code}</T>
        <T v="h2">{s.product.name}</T>
        <T v="small" color={colors.muted}>{s.product.sku}</T>
      </View>
      <T weight="semibold" color={colors.text2}>How many {unit} are in this box?</T>
      <QtyAdjust label="Quantity in box" unit={unit} value={pending.quantity} parse={parseBoxQty}
        onChange={(n) => dispatch({ type: 'set_quantity', quantity: n })} canDec={pending.quantity > 1} canInc={pending.quantity < MAX_BOX_QTY} />
      <T v="small" color={isDefaultQty(s) ? colors.muted : colors.urgent}>
        {isDefaultQty(s) ? `Usual full box: ${qty(s.defaultQty)} ${unit}. Change it for a part box.` : `Part box. Usual full box is ${qty(s.defaultQty)} ${unit}.`}
      </T>
      {bindError ? <Banner tone="error" title={bindError} /> : null}
      <Button label={`Confirm ${qty(pending.quantity)} ${unit}`} variant="primary" size="xl" loading={busy} onPress={() => { void confirm(); }} />
      <Button label="Cancel" onPress={() => { setBindError(null); dispatch({ type: 'cancel_pending' }); }} />
      <T v="small" color={colors.muted} align="center">Once confirmed, only a manager can undo this box.</T>
    </PanelCard>
  ) : null;

  return (
    <View style={{ flex: 1 }}>
      <ScreenTitle title="Receive stock" />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
        <View style={[card, { padding: 16, gap: 10 }]}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <T v="h2">{s.product.name}</T>
              <T color={colors.muted}>{s.product.sku}</T>
            </View>
            <Button label="Change" onPress={() => { dispatch({ type: 'reset' }); setSearch(''); setOutcome(null); }} style={{ minHeight: 48 }} />
          </View>
          <View style={{ height: 1, backgroundColor: colors.border }} />
          <T color={colors.text2}>Usual full box: <T weight="bold">{qty(s.defaultQty)} {unit}</T></T>
        </View>
        {s.notice ? <Banner tone="error" title={s.notice} /> : null}

        <View style={[card, { padding: 16, gap: 4 }]}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <T v="label" color={colors.muted}>Received now</T>
            <T weight="semibold" color={colors.text2}>{s.boxes.length} {s.boxes.length === 1 ? 'box' : 'boxes'}</T>
          </View>
          {s.boxes.length === 0 ? <T color={colors.muted} style={{ paddingVertical: 12 }}>No boxes yet. Tap Scan sticker.</T> : null}
          {[...s.boxes].reverse().map((b) => (
            <View key={b.code} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 48, borderBottomWidth: 1, borderBottomColor: colors.border }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Check size={20} color={colors.accent} strokeWidth={3} /><T weight="semibold">{b.code}</T></View>
              <T weight="bold">{qty(b.quantity)} {unit}</T>
            </View>
          ))}
          {s.boxes.length ? (
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingTop: 12 }}>
              <T weight="semibold" color={colors.text2}>Total</T>
              <T v="h2" weight="bold">{qty(total)} {unit}</T>
            </View>
          ) : null}
        </View>
      </ScrollView>
      <View style={{ padding: 16, gap: 10, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border }}>
        <Button label="SCAN STICKER" variant="primary" size="xl" icon={<ScanLine size={30} color={colors.white} />} onPress={() => { setOutcome(null); setScanner('sticker'); }} />
      </View>

      <ScannerModal open={scanner === 'sticker'} onClose={closeScanner} onCode={onStickerCode} title="Scan box stickers" hint="Scan a blank sticker on the box."
        panel={panel} outcome={outcome} onOutcome={setOutcome}>
        <T weight="semibold" color={colors.white} numberOfLines={1}>{s.product.name}</T>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <T weight="bold" color={colors.white}>{s.boxes.length} {s.boxes.length === 1 ? 'box' : 'boxes'} received</T>
          <T weight="bold" color={colors.white}>{qty(total)} {unit}</T>
        </View>
      </ScannerModal>
    </View>
  );
}
