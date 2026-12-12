import { useQuery } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import { useRouter } from 'expo-router';
import { Box, CircleCheckBig, PackageCheck, ScanLine, Search } from 'lucide-react-native';
import { useEffect, useReducer, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PanelCard, QtyAdjust } from '../components/qty-adjust';
import { ScannerModal, type ScanOutcome } from '../components/scanner';
import { Banner, Button, IconDot, Input, T, TopBar } from '../components/ui';
import { ApiError, errorMessage } from '../lib/api/client';
import { productsApi, qrApi, type ProductLite } from '../lib/api/endpoints';
import { errorTitle } from '../lib/i18n';
import { qty } from '../lib/packing';
import { clampBoxQty, initialReceive, isDefaultQty, MAX_BOX_QTY, MIN_BOX_QTY, parseBoxQty, parseExpectedBoxes, receiveProgress, receiveReducer, receiveTotal, type ReceiveProduct } from '../lib/receive';
import { useLang, useT } from '../lib/settings';
import { feedback } from '../lib/sound';
import { quantityStepForUnit } from '../lib/take';
import { colors, hairline, radius } from '../lib/theme';

const toReceiveProduct = (p: ProductLite): ReceiveProduct => ({ id: p.id, sku: p.sku, name: p.name, units: p.units, baseUnit: p.units.find((u) => u.isBase)?.unitCode ?? 'PCS' });
/** Largest number of box icons drawn; beyond that the count is shown in numbers only. */
const MAX_BOX_ICONS = 30;
const MAX_EXPECTED_BOXES = 999;

/**
 * Receive goods in three steps, each one screen:
 *   1. Which product? (scan its label, or type)   2. How many boxes came? (+ / -)   3. Scan one new sticker per box.
 * Blue throughout, so it never looks like packing.
 */
export default function Receive() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const t = useT();
  const [lang] = useLang();
  const [s, dispatch] = useReducer(receiveReducer, initialReceive);
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [boxCount, setBoxCount] = useState(1);
  const [scanner, setScanner] = useState<null | 'pick' | 'sticker'>(null);
  const [outcome, setOutcome] = useState<ScanOutcome | null>(null);
  const [busy, setBusy] = useState(false);
  const [quantityValid, setQuantityValid] = useState(true);
  const [bindError, setBindError] = useState<string | null>(null);
  // One idempotency key per (sticker, quantity) submission: a retry after a lost reply reuses it and books the box once
  const keyRef = useRef<{ code: string; quantity: number; key: string } | null>(null);
  const sRef = useRef(s); sRef.current = s;
  const receiveSession = useRef(0);

  useEffect(() => { const id = setTimeout(() => setDebounced(search.trim()), 300); return () => clearTimeout(id); }, [search]);
  const results = useQuery({ queryKey: ['products', 'search', debounced], queryFn: () => productsApi.search(debounced), enabled: debounced.length >= 2 && !s.product });

  const unit = s.product?.baseUnit ?? '';
  const boxStep = quantityStepForUnit(unit);
  const total = receiveTotal(s.boxes);
  const progress = receiveProgress(s);
  const canChangeTarget = !busy && !s.pending;

  const choose = (p: ReceiveProduct) => { receiveSession.current += 1; dispatch({ type: 'select_product', product: p }); setBoxCount(1); };
  const resetAll = () => { receiveSession.current += 1; dispatch({ type: 'reset' }); setBoxCount(1); setSearch(''); setOutcome(null); };
  const fail = (code: string, message?: string): ScanOutcome => { feedback.error(); return { ok: false, title: errorTitle(lang, code), message: lang === 'en' ? message : undefined }; };

  const onPickCode = async (code: string): Promise<ScanOutcome | null> => {
    const session = receiveSession.current;
    try {
      const p = await productsApi.byCode(code);
      if (session !== receiveSession.current) return null;
      feedback.success(); choose(toReceiveProduct(p)); setScanner(null);
      return { ok: true, title: p.name };
    } catch { if (session !== receiveSession.current) return null; return fail('UNKNOWN_CODE', 'No product matches this code.'); }
  };

  const onStickerCode = async (code: string): Promise<ScanOutcome | null> => {
    const session = receiveSession.current;
    const productId = sRef.current.product?.id;
    setBindError(null); setOutcome(null);
    if (receiveProgress(sRef.current).complete) return { ok: true, title: t('receive.allDone') };
    try {
      const v = await qrApi.get(code);
      if (session !== receiveSession.current || sRef.current.product?.id !== productId) return null;
      if (v.status !== 'BLANK') {
        const body = v.status === 'VOID' ? { status: 'VOID' } : { productName: v.productName, remainingQty: v.remainingQty };
        return fail('QR_ALREADY_USED', errorMessage(new ApiError(422, { code: 'QR_ALREADY_USED', ...body })));
      }
      if (sRef.current.boxes.some((b) => b.code === v.code)) return fail('ALREADY_RECEIVED', `${v.code} was already received.`);
      setQuantityValid(true); dispatch({ type: 'scanned', code: v.code });
      return null;
    } catch (e) {
      if (session !== receiveSession.current || sRef.current.product?.id !== productId) return null;
      return fail(e instanceof ApiError ? e.code : 'generic', errorMessage(e));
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
      const after = receiveProgress({ boxes: [...cur.boxes, { code, quantity }], expectedBoxes: cur.expectedBoxes });
      setOutcome({ ok: true, title: `${t('receive.saved')}: ${qty(quantity)} ${cur.product.baseUnit}`, message: t('receive.received', { n: after.received, m: after.expected }) });
    } catch (e) {
      feedback.error();
      setBindError(e instanceof ApiError ? `${errorTitle(lang, e.code)}${lang === 'en' ? `: ${e.message}` : ''}` : errorMessage(e));
      // A sticker someone else just used, or a switched-off product, cannot succeed on retry
      if (e instanceof ApiError && ['QR_ALREADY_USED', 'UNKNOWN_QR', 'PRODUCT_INACTIVE'].includes(e.code)) { keyRef.current = null; }
    } finally { setBusy(false); }
  };

  const closeScanner = () => { receiveSession.current += 1; setScanner(null); setOutcome(null); setBindError(null); dispatch({ type: 'cancel_pending' }); };

  // ───────────── 1. which product ─────────────
  if (!s.product) {
    return (
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: colors.bg }}>
        <TopBar title={t('receive.title')} onBack={() => router.back()} />
        <Steps step={1} />
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 14 }}>
          <T v="title" weight="bold">{t('receive.step1')}</T>
          <Button label={t('receive.scanLabel')} variant="receive" size="xl" icon={<ScanLine size={34} color={colors.white} />} onPress={() => setScanner('pick')} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 }}>
            <Search size={24} color={colors.muted} />
            <T weight="semibold" color={colors.muted}>{t('receive.orSearch')}</T>
          </View>
          <Input value={search} onChangeText={setSearch} placeholder={t('receive.search')} autoCorrect={false} autoCapitalize="none" style={{ fontSize: 22, minHeight: 64 }} />
          {results.error ? <Banner tone="error" title={errorMessage(results.error)} /> : null}
          {(results.data?.items ?? []).map((p) => (
            <Pressable key={p.id} accessibilityRole="button" accessibilityLabel={p.name} onPress={() => choose(toReceiveProduct(p))}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, minHeight: 80, borderRadius: radius, borderWidth: hairline, borderColor: colors.border, backgroundColor: pressed ? colors.receiveSoft : colors.surface })}>
              <IconDot color={colors.receive} size={48}><Box size={26} color={colors.white} /></IconDot>
              <View style={{ flex: 1 }}>
                <T weight="bold" style={{ fontSize: 20, lineHeight: 26 }}>{p.name}</T>
                <T weight="semibold" color={colors.muted}>{p.sku}</T>
              </View>
            </Pressable>
          ))}
          {debounced.length >= 2 && results.data && !results.data.items.length ? <T v="h2" weight="regular" color={colors.muted} align="center">{t('receive.noProduct')}</T> : null}
        </ScrollView>
        <ScannerModal open={scanner === 'pick'} onClose={() => { receiveSession.current += 1; setScanner(null); }} onCode={onPickCode} title={t('receive.scanLabel')} doneLabel={t('orders.cancel')} />
      </KeyboardAvoidingView>
    );
  }

  const header = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: radius, backgroundColor: colors.receiveSoft }}>
      <IconDot color={colors.receive} size={52}><Box size={28} color={colors.white} /></IconDot>
      <View style={{ flex: 1 }}>
        <T weight="bold" style={{ fontSize: 22, lineHeight: 28 }} numberOfLines={2}>{s.product.name}</T>
        <T weight="semibold" color={colors.receive}>{s.product.sku}  ·  {t('receive.usual', { n: `${qty(s.defaultQty)} ${unit}` })}</T>
      </View>
    </View>
  );

  // ───────────── 2. how many boxes ─────────────
  if (s.expectedBoxes === null) {
    const min = Math.max(1, s.boxes.length);
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <TopBar title={t('receive.title')} onBack={resetAll} />
        <Steps step={2} />
        <ScrollView contentContainerStyle={{ padding: 16, gap: 18 }}>
          {header}
          <T v="title" weight="bold">{t('receive.step2')}</T>
          <QtyAdjust label={t('receive.boxes')} unit={t('receive.boxes')} value={Math.max(boxCount, min)} parse={(v) => { const c = parseExpectedBoxes(v); return c && c >= min && c <= MAX_EXPECTED_BOXES ? c : null; }}
            onChange={(c) => setBoxCount(Math.min(MAX_EXPECTED_BOXES, Math.max(min, c)))} canDec={boxCount > min} canInc={boxCount < MAX_EXPECTED_BOXES} />
          <BoxIcons filled={0} total={Math.max(boxCount, min)} />
        </ScrollView>
        <View style={{ padding: 16, paddingBottom: Math.max(insets.bottom, 16), gap: 10, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border }}>
          <Button label={t('receive.start')} variant="receive" size="xl" icon={<ScanLine size={34} color={colors.white} />} onPress={() => dispatch({ type: 'set_expected_boxes', count: Math.max(boxCount, min) })} />
          <Button label={t('receive.change')} onPress={resetAll} />
        </View>
      </View>
    );
  }

  // ───────────── 3. scan one sticker per box ─────────────
  const pending = s.pending;
  const panel = pending ? (
    <PanelCard>
      <T v="h2" weight="bold" numberOfLines={2}>{s.product.name}</T>
      <T weight="bold" color={colors.receive}>{t('receive.boxOf', { i: progress.received + 1, n: progress.expected })}</T>
      <T v="h2" weight="semibold" color={colors.text2} align="center">{t('receive.inBox')}</T>
      <QtyAdjust label={t('receive.inBox')} unit={unit} value={pending.quantity} parse={(v) => parseBoxQty(v, boxStep)} decimal={boxStep < 1} step={boxStep} onValidityChange={setQuantityValid}
        onChange={(n) => dispatch({ type: 'set_quantity', quantity: clampBoxQty(n) })} canDec={pending.quantity > (boxStep === 1 ? 1 : MIN_BOX_QTY)} canInc={pending.quantity < MAX_BOX_QTY} />
      {!isDefaultQty(s) ? <T weight="bold" color={colors.urgent} align="center">{t('receive.partBox')}  ·  {t('receive.usual', { n: `${qty(s.defaultQty)} ${unit}` })}</T> : null}
      {bindError ? <Banner tone="error" title={bindError} /> : null}
      <Button label={t('receive.confirm', { n: `${qty(pending.quantity)} ${unit}` })} variant="ok" size="xl" icon={<CircleCheckBig size={30} color={colors.white} />} disabled={!quantityValid} loading={busy} onPress={() => { void confirm(); }} />
      <Button label={t('orders.cancel')} disabled={busy} onPress={() => { setQuantityValid(true); setBindError(null); dispatch({ type: 'cancel_pending' }); }} />
      <T v="small" color={colors.muted} align="center">{t('receive.managerUndo')}</T>
    </PanelCard>
  ) : null;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <TopBar title={t('receive.title')} onBack={() => router.back()} />
      <Steps step={3} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
        {header}
        {s.notice ? <Banner tone="error" title={s.notice} /> : null}
        <View style={{ alignItems: 'center', gap: 4, paddingVertical: 8 }}>
          <T weight="bold" color={progress.complete ? colors.ok : colors.receive} style={{ fontSize: 56, lineHeight: 62 }}>{progress.received} / {progress.expected}</T>
          <T v="h2" weight="semibold" color={colors.text2}>{t('receive.boxes')}</T>
        </View>
        <BoxIcons filled={progress.received} total={progress.expected} />
        {s.boxes.length ? (
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 14, borderRadius: radius, backgroundColor: colors.surface, borderWidth: hairline, borderColor: colors.border }}>
            <T v="h2" weight="semibold" color={colors.text2}>{t('receive.total')}</T>
            <T weight="bold" style={{ fontSize: 30 }}>{qty(total)} {unit}</T>
          </View>
        ) : null}
        {[...s.boxes].reverse().map((b) => (
          <View key={b.code} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, paddingHorizontal: 12, borderRadius: radius, backgroundColor: colors.okSoft }}>
            <PackageCheck size={26} color={colors.ok} />
            <T weight="semibold" color={colors.text2} style={{ flex: 1 }} numberOfLines={1}>{b.code}</T>
            <T weight="bold" style={{ fontSize: 22 }}>{qty(b.quantity)} {unit}</T>
          </View>
        ))}
        {canChangeTarget && !progress.complete ? (
          <Button label={t('receive.change')} variant="ghost" onPress={() => { receiveSession.current += 1; setBoxCount(progress.expected); dispatch({ type: 'change_expected_boxes' }); setScanner(null); }} />
        ) : null}
      </ScrollView>
      <View style={{ padding: 16, paddingBottom: Math.max(insets.bottom, 16), gap: 10, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border }}>
        {progress.complete
          ? <Button label={t('receive.finish')} variant="ok" size="xl" icon={<CircleCheckBig size={32} color={colors.white} />} onPress={resetAll} />
          : <>
            <Button label={t('receive.scanSticker')} variant="receive" size="xl" icon={<ScanLine size={34} color={colors.white} />} disabled={busy} onPress={() => { setOutcome(null); setScanner('sticker'); }} />
            {progress.received > 0 ? <Button label={t('receive.finishEarly', { n: progress.received })} disabled={!canChangeTarget} onPress={() => dispatch({ type: 'set_expected_boxes', count: progress.received })} /> : null}
          </>}
      </View>

      <ScannerModal open={scanner === 'sticker'} onClose={closeScanner} onCode={onStickerCode} title={t('receive.scanSticker')}
        panel={panel} outcome={outcome} onOutcome={setOutcome}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <T weight="bold" color={colors.white} numberOfLines={1} style={{ flex: 1 }}>{s.product.name}</T>
          <T weight="bold" color={colors.white} style={{ fontSize: 28 }}>{progress.received}/{progress.expected}</T>
        </View>
      </ScannerModal>
    </View>
  );
}

/** One box icon per expected box: blue filled when received, grey outline when still to come. */
function BoxIcons({ filled, total }: { filled: number; total: number }) {
  const shown = Math.min(total, MAX_BOX_ICONS);
  const filledShown = total ? Math.min(shown, Math.round((filled / total) * shown)) : 0;
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={`${filled} / ${total}`} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
      {Array.from({ length: shown }, (_, i) => (
        <View key={i} style={{ width: 40, height: 40, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: i < filledShown ? colors.receive : colors.surface, borderWidth: 2, borderColor: i < filledShown ? colors.receive : colors.borderStrong }}>
          <Box size={22} color={i < filledShown ? colors.white : colors.borderStrong} />
        </View>
      ))}
    </View>
  );
}

/** Three numbered circles: where the worker is in receiving. */
function Steps({ step }: { step: 1 | 2 | 3 }) {
  return (
    <View accessibilityLabel={`${step} / 3`} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 10, gap: 6, backgroundColor: colors.surface }}>
      {[1, 2, 3].map((n) => (
        <View key={n} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: n < step ? colors.ok : n === step ? colors.receive : colors.border }}>
            {n < step ? <CircleCheckBig size={22} color={colors.white} /> : <T weight="bold" color={n === step ? colors.white : colors.muted}>{n}</T>}
          </View>
          {n < 3 ? <View style={{ width: 32, height: 4, borderRadius: 2, backgroundColor: n < step ? colors.ok : colors.border }} /> : null}
        </View>
      ))}
    </View>
  );
}
