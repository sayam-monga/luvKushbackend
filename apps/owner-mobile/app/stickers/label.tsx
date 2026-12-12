import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import { ScannerModal } from '../../components/scanner';
import { Badge, Banner, Button, Card, Field, Input, LinkText, Loading, Row, Screen, SearchInput, SectionTitle, Segmented, T } from '../../components/ui';
import { productsApi, qrApi } from '../../lib/api/endpoints';
import { ApiError } from '../../lib/api/errors';
import type { Product } from '../../lib/api/types';
import { useAuth } from '../../lib/auth';
import { num, qty } from '../../lib/format';
import { haptic } from '../../lib/haptics';
import { useDebounce } from '../../lib/hooks/use-debounce';
import { useIdempotencyKey } from '../../lib/hooks/use-idempotency-key';
import { clampQuantity, defaultBoxQuantity, initialLabelMode, parseStickerCode, plannedBoxProgress, remainingToLabel, round4, stickerError, usualBoxFromUnits } from '../../lib/stickers';
import type { LabelMode } from '../../lib/stickers';
import { colors } from '../../lib/theme';

type Mode = LabelMode;
interface Entry { code: string; quantity: string; mode: Mode }

/** Receiving has no upper bound: new goods are not in stock yet, so there is nothing to cap against. */
const NO_CAP = Number.MAX_SAFE_INTEGER;

export default function LabelStockScreen() {
  const params = useLocalSearchParams<{ productId?: string; mode?: string; code?: string }>();
  const qc = useQueryClient();
  const { can } = useAuth();
  const canTag = can('inventory.adjust');
  const key = useIdempotencyKey();
  const [mode, setMode] = useState<Mode>(initialLabelMode(params.mode, canTag));
  const [product, setProduct] = useState<Product | null>(null);
  const [loadingProduct, setLoadingProduct] = useState(!!params.productId);
  const [baseline, setBaseline] = useState<number | null>(null);
  const [reconciliationLoading, setReconciliationLoading] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [plannedBoxes, setPlannedBoxes] = useState('');
  const [scanningStarted, setScanningStarted] = useState(false);
  const [code, setCode] = useState(params.code ? parseStickerCode(params.code) : '');
  const [qtyText, setQtyText] = useState('');
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<Product[]>([]);
  const [scanning, setScanning] = useState<'sticker' | 'product' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastOk, setLastOk] = useState<string | null>(null);
  const chooseRequest = useRef(0);
  const loadedParamProduct = useRef<string | null>(null);
  const s = useDebounce(search.trim());

  const received = mode === 'RECEIVE';
  const unit = product?.units.find((u) => u.isBase)?.unitCode ?? '';
  const usual = product ? usualBoxFromUnits(product.units) : 1;
  const remaining = received || baseline === null ? null : remainingToLabel(baseline, entries);
  const cap = remaining ?? NO_CAP;
  const plannedCount = Number(plannedBoxes);
  const receiveProgress = plannedBoxProgress(plannedCount, entries.filter((e) => e.mode === mode).length);
  const progressDots = Math.min(receiveProgress.target, 20);
  const filledDots = receiveProgress.completed > 0 && receiveProgress.target > 0 ? Math.ceil((receiveProgress.completed / receiveProgress.target) * progressDots) : 0;
  const planComplete = received && receiveProgress.done;

  // Product list while searching
  useEffect(() => {
    if (product || s.length < 2) { setResults([]); return; }
    let live = true;
    productsApi.list({ search: s, pageSize: 8 }).then((r) => { if (live) setResults(r.items); }).catch(() => { if (live) setResults([]); });
    return () => { live = false; };
  }, [s, product]);

  const choose = useCallback(async (p: Product) => {
    const request = ++chooseRequest.current;
    setProduct(p); setEntries([]); setBaseline(null); setReconciliationLoading(mode === 'TAG_EXISTING'); setError(null); setLastOk(null); setQtyText(''); setPlannedBoxes(''); setScanningStarted(false);
    try {
      if (mode === 'TAG_EXISTING') {
        const rows = await qrApi.reconciliation({ search: p.sku });
        if (request !== chooseRequest.current) return;
        const row = rows.find((r) => r.productId === p.id);
        setBaseline(row ? num(row.unstickered) : 0);
      }
    } catch (e) { if (request === chooseRequest.current) setError(stickerError(e)); }
    finally { if (request === chooseRequest.current) setReconciliationLoading(false); }
  }, [mode]);

  const resetSelection = () => {
    chooseRequest.current += 1;
    setProduct(null); setEntries([]); setBaseline(null); setCode(''); setQtyText(''); setPlannedBoxes(''); setScanningStarted(false); setError(null); setLastOk(null); setReconciliationLoading(false);
  };

  const retryReconciliation = () => {
    if (!product) return;
    const current = product;
    setError(null); setBaseline(null); setReconciliationLoading(true);
    const request = ++chooseRequest.current;
    qrApi.reconciliation({ search: current.sku }).then((rows) => {
      if (request !== chooseRequest.current) return;
      const row = rows.find((r) => r.productId === current.id);
      setBaseline(row ? num(row.unstickered) : 0);
    }).catch((e) => {
      if (request === chooseRequest.current) setError(stickerError(e));
    }).finally(() => {
      if (request === chooseRequest.current) setReconciliationLoading(false);
    });
  };

  useEffect(() => {
    if (!params.productId || loadedParamProduct.current === params.productId) return;
    loadedParamProduct.current = params.productId;
    productsApi.get(params.productId).then(choose).catch((e) => setError(stickerError(e))).finally(() => setLoadingProduct(false));
  }, [params.productId, choose]);

  // Fill the quantity with the usual box whenever the product, mode or remaining amount changes
  useEffect(() => {
    if (!product) return;
    const d = defaultBoxQuantity(usual, remaining);
    setQtyText(d > 0 ? String(round4(d)) : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product, mode, remaining === null ? null : entries.length, baseline]);

  if (!can('inventory.add')) return <Screen><T color={colors.text2}>Labelling stock needs permission to add stock.</T></Screen>;

  const acceptSticker = async (raw: string): Promise<{ ok: boolean; message: string }> => {
    const c = parseStickerCode(raw);
    if (!c) return { ok: false, message: 'Enter a sticker code.' };
    try {
      const v = await qrApi.get(c);
      if (v.status !== 'BLANK') {
        const msg = v.status === 'VOID' ? `${v.code} was voided. Use a fresh blank sticker.` : `${v.code} is already on a box (${qty(v.remainingQty)} ${v.baseUnit ?? ''} of ${v.productName ?? 'a product'}). Use a fresh blank sticker.`;
        setError(msg);
        return { ok: false, message: msg };
      }
      key.settle(); setCode(v.code); setQtyText(String(round4(defaultBoxQuantity(usual, remaining)))); setError(null);
      return { ok: true, message: `${v.code} is blank and ready` };
    } catch (e) {
      const msg = stickerError(e);
      setError(msg);
      return { ok: false, message: msg };
    }
  };

  const clamped = clampQuantity(qtyText, cap);
  const canConfirm = !!product && !!code && clamped.value !== null && !busy && !(received && planComplete) && (received || canTag) && (received || (baseline !== null && (remaining ?? 0) > 0));

  const confirm = async () => {
    if (!product || !code || clamped.value === null || planComplete) return;
    setBusy(true); setError(null);
    const quantity = String(clamped.value);
    try {
      await qrApi.bind(code, { productId: product.id, quantity, mode }, key.get());
      key.settle();
      haptic.success();
      setEntries((e) => [{ code, quantity, mode }, ...e]);
      setLastOk(`${code}: ${qty(quantity)} ${unit}`);
      setCode('');
      for (const k of ['stock', 'stickers', 'recon']) void qc.invalidateQueries({ queryKey: [k] });
      const left = received ? plannedCount - entries.length - 1 : remainingToLabel(baseline ?? 0, [{ quantity }, ...entries]);
      if (Platform.OS !== 'web' && left > 0) setScanning('sticker'); // keep the loop moving with one hand
    } catch (e) {
      key.settle(e);
      if (e instanceof ApiError && e.code === 'TAG_EXCEEDS_STOCK' && e.body.unstickered !== undefined) {
        // The server's figure wins: other people may have labelled or sold stock since we loaded it
        setBaseline(num(e.body.unstickered as string) + entries.reduce((n, x) => n + num(x.quantity), 0));
      }
      setError(stickerError(e));
    } finally {
      setBusy(false);
    }
  };

  // ───────── step 1: pick a product ─────────
  if (!product) {
    return (
      <Screen>
        <Segmented value={mode} onChange={(m) => { setMode(m); setPlannedBoxes(''); }} options={[...(canTag ? [{ value: 'TAG_EXISTING' as const, label: 'Label shelf stock' }] : []), { value: 'RECEIVE', label: 'New stock arrived' }]} />
        <FlowSteps labels={received ? ['Product', 'Box count', 'Scan'] : ['Product', 'Label boxes']} activeIndex={0} />
        {!canTag ? <Banner tone="amber">Labeling stock already counted needs manager permission. Select New stock arrived only if these goods should increase inventory.</Banner> : null}
        <T color={colors.text2} style={{ marginTop: 12, marginBottom: 12 }}>
          {received ? 'Pick the product that arrived. Each sticker you link adds that quantity to stock.' : 'Pick a product, then put a blank sticker on each box already on the shelf. Stock does not change.'}
        </T>
        {loadingProduct ? <Loading /> : (
          <>
            <SearchInput value={search} onChangeText={setSearch} placeholder="Product name, SKU or barcode" onScan={() => setScanning('product')} />
            {results.length ? (
              <View style={{ marginTop: 12 }}>
                <Card>{results.map((p, i, a) => <Row key={p.id} title={p.name} subtitle={p.sku} chevron last={i === a.length - 1} onPress={() => { void choose(p); }} />)}</Card>
              </View>
            ) : s.length >= 2 ? <T v="small" color={colors.muted} style={{ marginTop: 12 }}>No products match.</T> : null}
            {error ? <View style={{ marginTop: 12 }}><Banner tone="red">{error}</Banner></View> : null}
          </>
        )}
        <ScannerModal open={scanning === 'product'} onClose={() => setScanning(null)} title="Scan the product barcode"
          onCode={async (c) => {
            try { const p = await productsApi.byCode(c); void choose(p); return { ok: true, message: `Found ${p.name}` }; }
            catch (e) { return { ok: false, message: e instanceof ApiError && e.status === 404 ? `No product with code "${c}"` : stickerError(e) }; }
          }} />
      </Screen>
    );
  }

  // ───────── step 2: the labelling loop ─────────
  const allDone = !received && baseline !== null && (remaining ?? 0) <= 0;
  const total = entries.reduce((n, x) => n + num(x.quantity), 0);
  return (
    <Screen footer={planComplete || allDone
      ? <Button label={received ? 'Finish receiving' : 'Label another product'} variant="primary" onPress={resetSelection} />
      : <Button label={received ? 'Add to stock' : 'Confirm label'} variant="primary" disabled={!canConfirm} loading={busy} onPress={() => { void confirm(); }} />}>
      {!scanningStarted && entries.length === 0 && !busy && !code ? (
        <Segmented value={mode} onChange={(m) => { setMode(m); setError(null); key.settle(); setPlannedBoxes(''); }} options={[...(canTag ? [{ value: 'TAG_EXISTING' as const, label: 'Label shelf stock' }] : []), { value: 'RECEIVE', label: 'New stock arrived' }]} />
      ) : <T v="small" weight="semibold" color={colors.text2}>{received ? 'Receiving new stock' : 'Labelling stock already on the shelf'}</T>}
      <FlowSteps labels={received ? ['Product', 'Box count', 'Scan'] : ['Product', 'Label boxes']} activeIndex={received ? (scanningStarted ? 2 : 1) : 1} />
      {!canTag ? <View style={{ marginTop: 10 }}><Banner tone="amber">Labeling stock already counted needs manager permission. Select New stock arrived only if these goods should increase inventory.</Banner></View> : null}

      <Card padded style={{ marginTop: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
          <View style={{ flex: 1, paddingRight: 8 }}>
            <T weight="semibold">{product.name}</T>
            <T v="small" color={colors.muted}>{`${product.sku} · usual box ${qty(usual)} ${unit}`}</T>
          </View>
          {!busy && !code ? <LinkText label="Change product or mode" onPress={resetSelection} /> : null}
        </View>
        {received ? (
          <View style={{ marginTop: 14 }}>
            <T v="caption" color={colors.muted}>Added this session</T>
            <T style={{ fontSize: 34, lineHeight: 40 }} weight="semibold" num>{`${qty(total)} ${unit}`}</T>
          </View>
        ) : baseline === null ? reconciliationLoading ? <Loading /> : null : (
          <View style={{ marginTop: 14 }}>
            <T v="caption" color={colors.muted}>Still to label</T>
            <T style={{ fontSize: 34, lineHeight: 40 }} weight="semibold" num color={allDone ? colors.success : colors.text}>{`${qty(remaining)} ${unit}`}</T>
            <T v="caption" color={colors.muted} num>{`${qty(baseline)} ${unit} had no sticker when you started`}</T>
          </View>
        )}
      </Card>

      {allDone ? <View style={{ marginTop: 12 }}><Banner tone="green" title="All labelled">Every box of this product now has a sticker.</Banner></View> : null}
      {lastOk && !error ? <View style={{ marginTop: 12 }}><Banner tone="green">{`Saved ${lastOk}`}</Banner></View> : null}
      {error ? <View style={{ marginTop: 12 }}><Banner tone="red">{error}</Banner></View> : null}
      {!received && baseline === null && !reconciliationLoading && error ? <Button label="Retry stock check" variant="secondary" onPress={retryReconciliation} style={{ marginTop: 10 }} /> : null}

      {received && !scanningStarted ? (
        <View style={{ marginTop: 12 }}>
          <Field label="How many boxes arrived?" hint="You can adjust the contents of each box after scanning its sticker.">
            <Input value={plannedBoxes} onChangeText={(t) => setPlannedBoxes(t.replace(/[^0-9]/g, ''))} keyboardType="number-pad" numeric accessibilityLabel="Planned box count" />
          </Field>
          <Button label="Start scanning" variant="primary" disabled={!Number.isSafeInteger(plannedCount) || plannedCount < 1} onPress={() => setScanningStarted(true)} style={{ marginTop: 12 }} />
        </View>
      ) : received ? (
        <View style={{ marginTop: 12 }} accessibilityRole="progressbar" accessibilityLabel="Boxes scanned" accessibilityValue={{ min: 0, max: plannedCount, now: Math.min(entries.length, plannedCount) }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 }}>
            <T weight="semibold">{planComplete ? 'All planned boxes scanned' : 'Scan one sticker per box'}</T>
            <T num color={colors.text2}>{`${receiveProgress.completed} / ${receiveProgress.target}`}</T>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
            {Array.from({ length: progressDots }, (_, i) => <View key={i} style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: i < filledDots ? colors.accent : colors.border }} />)}
          </View>
          <Button label="Change planned count" onPress={() => setScanningStarted(false)} style={{ marginTop: 8 }} />
          {receiveProgress.completed > 0 && !planComplete ? <Button label={`Finish with ${receiveProgress.completed} boxes`} variant="secondary" onPress={() => { setPlannedBoxes(String(receiveProgress.completed)); }} style={{ marginTop: 8 }} /> : null}
        </View>
      ) : null}

      {(!received || scanningStarted) && !allDone && !(received && planComplete) && (received || baseline !== null) ? (
        <>
          <SectionTitle>Next box</SectionTitle>
          <Field label="Blank sticker">
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Input value={code} onChangeText={(t) => { setCode(t); key.settle(); }} placeholder="WQ-000123-K7M3QX" autoCapitalize="characters" autoCorrect={false}
                  returnKeyType="go" onSubmitEditing={() => { void acceptSticker(code); }} onBlur={() => { if (code.trim()) setCode(parseStickerCode(code)); }} accessibilityLabel="Sticker code" />
              </View>
              <Button label="Scan" variant="primary" onPress={() => setScanning('sticker')} style={{ minWidth: 72 }} />
            </View>
          </Field>
          {code ? <View style={{ marginTop: 12 }}>
            <Field label={`Quantity in this box (${unit})`} hint={clamped.capped ? `Capped at ${qty(cap)}, the most left to label.` : remaining !== null ? `At most ${qty(remaining)} ${unit} left to label.` : 'Change this for a short or partial box.'}>
              <Input value={qtyText} onChangeText={(t) => { setQtyText(t); key.settle(); }} numeric big keyboardType="decimal-pad" accessibilityLabel="Quantity in this box" />
            </Field>
          </View> : null}
          {clamped.capped ? <Button small label={`Use ${qty(cap)}`} style={{ marginTop: 8, alignSelf: 'flex-start' }} onPress={() => setQtyText(String(cap))} /> : null}
        </>
      ) : null}

      {entries.length ? (
        <>
          <SectionTitle right={<T v="small" num color={colors.muted}>{`${entries.length} box${entries.length === 1 ? '' : 'es'} · ${qty(total)} ${unit}`}</T>}>This session</SectionTitle>
          <Card>
            {entries.map((e, i, a) => <Row key={`${e.code}-${i}`} title={e.code} right={<T weight="medium" num>{`${qty(e.quantity)} ${unit}`}</T>} rightSub={<Badge tone="green">{e.mode === 'RECEIVE' ? 'Received' : 'Labelled'}</Badge>} last={i === a.length - 1} />)}
          </Card>
        </>
      ) : null}

      <ScannerModal open={scanning === 'sticker'} onClose={() => setScanning(null)} title="Scan a blank sticker" onCode={acceptSticker} />
    </Screen>
  );
}

function FlowSteps({ labels, activeIndex }: { labels: string[]; activeIndex: number }) {
  return <View style={{ flexDirection: 'row', gap: 8, marginTop: 10, marginBottom: 4 }} accessibilityLabel={`Step ${activeIndex + 1} of ${labels.length}: ${labels[activeIndex]}`}>
    {labels.map((label, index) => {
      const complete = index < activeIndex;
      const active = index === activeIndex;
      return <View key={label} style={{ minHeight: 34, flex: 1, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: complete || active ? colors.accentSoft : colors.subtle }}>
        <T v="caption" weight={complete || active ? 'semibold' : 'regular'} color={complete || active ? colors.accent : colors.muted}>{`${index + 1}. ${label}`}</T>
      </View>;
    })}
  </View>;
}
