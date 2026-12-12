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
import { clampBoxQty, initialReceive, isDefaultQty, MAX_BOX_QTY, MIN_BOX_QTY, parseBoxQty, parseExpectedBoxes, receiveProgress, receiveReducer, receiveTotal, type ReceiveProduct } from '../../lib/receive';
import { quantityStepForUnit } from '../../lib/take';
import { qty } from '../../lib/packing';
import { feedback } from '../../lib/sound';
import { colors } from '../../lib/theme';

const toReceiveProduct = (p: ProductLite): ReceiveProduct => ({ id: p.id, sku: p.sku, name: p.name, units: p.units, baseUnit: p.units.find((u) => u.isBase)?.unitCode ?? 'PCS' });
/** Receive goods: choose the product once, then scan one blank sticker per box. */
export default function Receive() {
  const [s, dispatch] = useReducer(receiveReducer, initialReceive);
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [expectedBoxesText, setExpectedBoxesText] = useState('');
  const [scanner, setScanner] = useState<null | 'pick' | 'sticker'>(null);
  const [outcome, setOutcome] = useState<ScanOutcome | null>(null);
  const [busy, setBusy] = useState(false);
  const [quantityValid, setQuantityValid] = useState(true);
  const [bindError, setBindError] = useState<string | null>(null);
  // One idempotency key per (sticker, quantity) submission: a retry after a lost reply reuses it and books the box once
  const keyRef = useRef<{ code: string; quantity: number; key: string } | null>(null);
  const sRef = useRef(s); sRef.current = s;
  const receiveSession = useRef(0);

  useEffect(() => { const t = setTimeout(() => setDebounced(search.trim()), 300); return () => clearTimeout(t); }, [search]);
  const results = useQuery({ queryKey: ['products', 'search', debounced], queryFn: () => productsApi.search(debounced), enabled: debounced.length >= 2 && !s.product });

  const unit = s.product?.baseUnit ?? '';
  const boxStep = quantityStepForUnit(unit);
  const total = receiveTotal(s.boxes);
  const progress = receiveProgress(s);
  const canChangeTarget = !busy && !s.pending;

  const onPickCode = async (code: string): Promise<ScanOutcome | null> => {
    const session = receiveSession.current;
    try {
      const p = await productsApi.byCode(code);
      if (session !== receiveSession.current) return { ok: false, title: 'Product selection cancelled' };
      receiveSession.current += 1;
      feedback.success(); dispatch({ type: 'select_product', product: toReceiveProduct(p) }); setExpectedBoxesText(''); setScanner(null);
      return { ok: true, title: p.name };
    } catch { if (session !== receiveSession.current) return null; feedback.error(); return { ok: false, title: 'Unknown label', message: 'No product matches this code.' }; }
  };

  const onStickerCode = async (code: string): Promise<ScanOutcome | null> => {
    const session = receiveSession.current;
    const productId = sRef.current.product?.id;
    setBindError(null); setOutcome(null);
    if (receiveProgress(sRef.current).complete) return { ok: false, title: 'All planned boxes received', message: 'Finish this receiving session before scanning more stickers.' };
    try {
      const v = await qrApi.get(code);
      if (session !== receiveSession.current || sRef.current.product?.id !== productId) return null;
      if (v.status !== 'BLANK') {
        feedback.error();
        const body = v.status === 'VOID' ? { status: 'VOID' } : { productName: v.productName, remainingQty: v.remainingQty };
        return { ok: false, title: 'Sticker already used', message: errorMessage(new ApiError(422, { code: 'QR_ALREADY_USED', ...body })) };
      }
      if (sRef.current.boxes.some((b) => b.code === v.code)) { feedback.error(); return { ok: false, title: 'Already received', message: `${v.code} was already received in this session.` }; }
      setQuantityValid(true); dispatch({ type: 'scanned', code: v.code });
      return null;
    } catch (e) {
      if (session !== receiveSession.current || sRef.current.product?.id !== productId) return null;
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
        <ReceiveSteps step={1} />
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 14 }}>
          <T color={colors.text2}>First choose the product. Next enter how many boxes arrived, then scan one sticker for each box.</T>
          <Button label="Scan product label" variant="primary" size="xl" icon={<ScanLine size={30} color={colors.white} />} onPress={() => setScanner('pick')} />
          <T color={colors.muted} align="center">or find the product</T>
          <Input label="Search by name or SKU" value={search} onChangeText={setSearch} autoCorrect={false} autoCapitalize="none" />
          {results.error ? <Banner tone="error" title={errorMessage(results.error)} /> : null}
          {(results.data?.items ?? []).map((p) => (
            <Pressable key={p.id} accessibilityRole="button" onPress={() => { receiveSession.current += 1; dispatch({ type: 'select_product', product: toReceiveProduct(p) }); setExpectedBoxesText(''); }}
              style={({ pressed }) => [card, { padding: 16, minHeight: 64, justifyContent: 'center', backgroundColor: pressed ? colors.pressed : colors.surface }]}>
              <T weight="semibold">{p.name}</T>
              <T v="small" color={colors.muted}>{p.sku}</T>
            </Pressable>
          ))}
          {debounced.length >= 2 && results.data && !results.data.items.length ? <T color={colors.muted} align="center">No product found.</T> : null}
        </ScrollView>
        <ScannerModal open={scanner === 'pick'} onClose={() => { receiveSession.current += 1; setScanner(null); }} onCode={onPickCode} title="Scan product label" doneLabel="Cancel" />
      </KeyboardAvoidingView>
    );
  }

  if (s.expectedBoxes === null) {
    const boxUnit = s.product.units.find((u) => !u.isBase && u.isDefaultPack)
      ?? s.product.units.filter((u) => !u.isBase).sort((a, b) => Number(b.conversionFactor) - Number(a.conversionFactor))[0];
    return (
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScreenTitle title="Receive stock" />
        <ReceiveSteps step={2} />
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 14 }}>
          <View style={[card, { padding: 16, gap: 6 }]}>
            <T v="h2">{s.product.name}</T>
            <T color={colors.muted}>{s.product.sku}</T>
            {boxUnit ? <T color={colors.text2}>Default: 1 {boxUnit.unitCode} = {qty(boxUnit.conversionFactor)} {unit}</T> : <T color={colors.text2}>Base unit: {unit}</T>}
          </View>
          <Input label="How many boxes arrived?" value={expectedBoxesText} onChangeText={setExpectedBoxesText} keyboardType="number-pad" inputMode="numeric" />
          <T v="small" color={colors.muted}>You will scan one sticker for each box. You can correct the quantity inside each box before confirming it.</T>
          {s.boxes.length > 0 ? <T weight="semibold" color={colors.text2}>{`${s.boxes.length} boxes are already bound to this SKU. Set the full expected count, including those boxes.`}</T> : null}
          <Button label="Start scanning" variant="primary" size="xl" disabled={!parseExpectedBoxes(expectedBoxesText) || (parseExpectedBoxes(expectedBoxesText) ?? 0) < s.boxes.length} onPress={() => {
            const count = parseExpectedBoxes(expectedBoxesText);
            if (count) dispatch({ type: 'set_expected_boxes', count });
          }} />
          {s.boxes.length ? <T v="small" color={colors.muted}>Confirmed boxes are already saved to stock. You can switch products and come back later to receive more.</T> : null}
          <Button label={s.boxes.length ? 'Save and switch product' : 'Choose a different product'} onPress={() => { dispatch({ type: 'reset' }); setExpectedBoxesText(''); setSearch(''); }} />
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  const pending = s.pending;
  const progressSlots = Math.min(progress.expected, RECEIVE_PROGRESS_DOTS);
  const filledSlots = progress.expected && progress.received > 0 ? Math.ceil((progress.received / progress.expected) * progressSlots) : 0;
  const panel = pending ? (
    <PanelCard>
      <View style={{ gap: 2 }}>
        <T v="label" color={colors.muted}>Box {pending.code}</T>
        <T v="h2">{s.product.name}</T>
        <T v="small" color={colors.muted}>{s.product.sku}</T>
      </View>
      <T weight="semibold" color={colors.text2}>How many {unit} are in this box?</T>
      <QtyAdjust label="Quantity in box" unit={unit} value={pending.quantity} parse={(text) => parseBoxQty(text, boxStep)} decimal={boxStep < 1} step={boxStep} onValidityChange={setQuantityValid}
        onChange={(n) => dispatch({ type: 'set_quantity', quantity: n })} canDec={pending.quantity > (boxStep === 1 ? 1 : MIN_BOX_QTY)} canInc={pending.quantity < MAX_BOX_QTY} />
      <T v="small" color={isDefaultQty(s) ? colors.muted : colors.urgent}>
        {isDefaultQty(s) ? `Usual full box: ${qty(s.defaultQty)} ${unit}. Change it for a part box.` : `Part box. Usual full box is ${qty(s.defaultQty)} ${unit}.`}
      </T>
      {bindError ? <Banner tone="error" title={bindError} /> : null}
      <Button label={`Confirm ${qty(pending.quantity)} ${unit}`} variant="primary" size="xl" disabled={!quantityValid} loading={busy} onPress={() => { void confirm(); }} />
      <Button label="Cancel" disabled={busy} onPress={() => { setQuantityValid(true); setBindError(null); dispatch({ type: 'cancel_pending' }); }} />
      <T v="small" color={colors.muted} align="center">Once confirmed, only a manager can undo this box.</T>
    </PanelCard>
  ) : null;

  return (
    <View style={{ flex: 1 }}>
      <ScreenTitle title="Receive stock" />
      <ReceiveSteps step={3} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
        <View style={[card, { padding: 16, gap: 10 }]}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <T v="h2">{s.product.name}</T>
              <T color={colors.muted}>{s.product.sku}</T>
            </View>
            <Button label="Change product" disabled={!canChangeTarget} onPress={() => { receiveSession.current += 1; dispatch({ type: 'reset' }); setExpectedBoxesText(''); setSearch(''); setOutcome(null); }} style={{ minHeight: 48 }} />
          </View>
          <View style={{ height: 1, backgroundColor: colors.border }} />
          <T color={colors.text2}>Default full box: <T weight="bold">{qty(s.defaultQty)} {unit}</T></T>
        </View>
        {s.notice ? <Banner tone="error" title={s.notice} /> : null}

        <View style={[card, { padding: 16, gap: 4 }]}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <T v="label" color={colors.muted}>Receiving progress</T>
            <T weight="semibold" color={colors.text2}>{progress.received} of {progress.expected} boxes</T>
          </View>
          <Button label="Change expected count" disabled={!canChangeTarget} onPress={() => { receiveSession.current += 1; setExpectedBoxesText(String(progress.expected)); dispatch({ type: 'change_expected_boxes' }); setScanner(null); }} />
          <View accessibilityLabel={`${progress.received} of ${progress.expected} boxes received`} accessibilityRole="progressbar" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7, paddingVertical: 8 }}>
            {Array.from({ length: progressSlots }, (_, i) => <View key={i} style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: i < filledSlots ? colors.accent : colors.borderStrong }} />)}
          </View>
          {s.boxes.length === 0 ? <T color={colors.muted} style={{ paddingVertical: 12 }}>No boxes yet. Scan the first sticker.</T> : null}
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
        {progress.complete
          ? <Button label="Finish receiving" variant="primary" size="xl" onPress={() => { receiveSession.current += 1; dispatch({ type: 'reset' }); setExpectedBoxesText(''); setSearch(''); setOutcome(null); }} />
          : <>
            <Button label="SCAN STICKER" variant="primary" size="xl" icon={<ScanLine size={30} color={colors.white} />} disabled={busy || progress.complete} onPress={() => { setOutcome(null); setScanner('sticker'); }} />
            {progress.received > 0 ? <Button label={`Finish with ${progress.received} boxes`} variant="secondary" disabled={!canChangeTarget} onPress={() => { dispatch({ type: 'set_expected_boxes', count: progress.received }); }} /> : null}
          </>}
      </View>

      <ScannerModal open={scanner === 'sticker'} onClose={() => { receiveSession.current += 1; closeScanner(); }} onCode={onStickerCode} title="Scan box stickers" hint="Scan a blank sticker on the box."
        panel={panel} outcome={outcome} onOutcome={setOutcome}>
        <T weight="semibold" color={colors.white} numberOfLines={1}>{s.product.name}</T>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <T weight="bold" color={colors.white}>{progress.received} of {progress.expected} boxes</T>
          <T weight="bold" color={colors.white}>{qty(total)} {unit}</T>
        </View>
        <View accessibilityLabel={`${progress.received} of ${progress.expected} boxes received`} accessibilityRole="progressbar" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
          {Array.from({ length: progressSlots }, (_, i) => <View key={i} style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: i < filledSlots ? colors.accent : colors.borderStrong }} />)}
        </View>
      </ScannerModal>
    </View>
  );
}

function ReceiveSteps({ step }: { step: 1 | 2 | 3 }) {
  const labels = ['Product', 'Box count', 'Scan'];
  return (
    <View accessibilityLabel={`Step ${step} of 3: ${labels[step - 1]}`} style={{ flexDirection: 'row', paddingHorizontal: 16, paddingVertical: 10, gap: 8 }}>
      {labels.map((label, index) => {
        const active = index + 1 === step;
        const done = index + 1 < step;
        return <View key={label} style={{ flex: 1, minHeight: 36, borderRadius: 8, justifyContent: 'center', alignItems: 'center', backgroundColor: active || done ? colors.accentSoft : colors.subtle }}>
          <T v="small" weight={active || done ? 'semibold' : 'regular'} color={active || done ? colors.accent : colors.muted}>{`${index + 1}. ${label}`}</T>
        </View>;
      })}
    </View>
  );
}

/** Cap visual dots so large receipts stay compact; exact totals remain in the progress label. */
const RECEIVE_PROGRESS_DOTS = 20;
