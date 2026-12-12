import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { OrderItemView, OrderView } from '@wholesaleos/contracts';
import { useScreenAwake } from '../../lib/awake';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { X } from 'lucide-react-native';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { FlatList, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PackLine } from '../../components/pack-line';
import { PanelCard, QtyAdjust } from '../../components/qty-adjust';
import { ReplaceStickerFlow } from '../../components/replace-sticker';
import { ScannerModal, type ScanOutcome } from '../../components/scanner';
import { Banner, Button, card, Centered, Input, Sheet, T, Tag, ProgressBar } from '../../components/ui';
import { ApiError, errorMessage } from '../../lib/api/client';
import { openLinesFromError, type OpenLine } from '../../lib/api/errors';
import { ordersApi, qrApi } from '../../lib/api/endpoints';
import { useAuth } from '../../lib/auth';
import { canMarkReady, initialPackState, lineState, looseLines, needText, orderProgress, packReducer, packedText, pickLabel, qrMatchesItem, qty, readySummary, scanErrorBanner } from '../../lib/packing';
import { settings } from '../../lib/settings';
import { clampTake, initialTake, maxTake, MIN_TAKE_QTY, parseTypedTake, quantityStepForUnit, takeToApi } from '../../lib/take';
import type { QrView } from '@wholesaleos/contracts';
import { onOrderEvent } from '../../lib/realtime';
import { feedback } from '../../lib/sound';
import { colors, hairline, radius } from '../../lib/theme';

const SHORT_REASONS = ['Out of stock', 'Damaged', 'Not found', 'Other'] as const;

export default function PackScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const insets = useSafeAreaInsets();
  const { session } = useAuth();
  useScreenAwake('packing'); // never let the screen sleep while packing
  const key = ['orders', 'detail', id];
  const q = useQuery({ queryKey: key, queryFn: () => ordersApi.get(id) });
  const [ps, dispatch] = useReducer(packReducer, initialPackState);
  const [scanning, setScanning] = useState(false);
  const [lineId, setLineId] = useState<string | null>(null);
  const [scanItemId, setScanItemId] = useState<string | null>(null);
  const [confirmReady, setConfirmReady] = useState(false);
  const [openList, setOpenList] = useState<OpenLine[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<ScanOutcome | null>(null);
  // Sticker scanned and waiting for "how many do I take" (skipped by the Quick scan setting)
  const [take, setTake] = useState<{ view: QrView; value: number; itemId: string } | null>(null);
  const [takeValid, setTakeValid] = useState(true);
  const scanSession = useRef(0);
  const [replacing, setReplacing] = useState(false);
  const o = q.data;

  const setOrder = useCallback((next: OrderView) => qc.setQueryData(key, next), [qc, id]); // eslint-disable-line react-hooks/exhaustive-deps
  const startLineScan = (itemId: string) => {
    scanSession.current += 1;
    setLineId(null);
    setScanItemId(itemId);
    setTake(null);
    setTakeValid(true);
    setOutcome(null);
    setScanning(true);
  };

  // Cancelled mid-packing: socket event, or the order refetched as CANCELLED
  useEffect(() => onOrderEvent((e) => { if (e.orderId === id && e.event === 'order.cancelled') dispatch({ type: 'cancelled' }); }), [id]);
  useEffect(() => { if (o?.status === 'CANCELLED') dispatch({ type: 'cancelled' }); }, [o?.status]);
  useEffect(() => {
    if (!session?.user.id || o?.status !== 'PICKING' || o.picker?.id === session.user.id) return;
    scanSession.current += 1;
    setScanning(false); setScanItemId(null); setTake(null); setLineId(null); setConfirmReady(false); setReplacing(false);
  }, [o?.status, o?.picker?.id, session?.user.id]);
  useEffect(() => { if (ps.cancelled) { setScanning(false); setLineId(null); setScanItemId(null); setConfirmReady(false); feedback.alarmBurst(); } return () => { if (ps.cancelled) feedback.stopAll(); }; }, [ps.cancelled]);

  // Not mine / not active: leave this screen in a sensible way
  // Only trust a status fetched after this screen opened: the cached copy from the detail screen may still say PENDING
  useEffect(() => { if (q.isFetchedAfterMount && o?.status === 'PENDING') router.replace(`/order/${id}`); }, [q.isFetchedAfterMount, o?.status, id, router]);

  /** POST the scan. quantity omitted: the server takes what the line needs, capped by the box. */
  const postScan = async (code: string, itemId: string, quantity?: number): Promise<ScanOutcome> => {
    try {
      const r = await ordersApi.scan(id, code, itemId, quantity === undefined ? undefined : takeToApi(quantity));
      setOrder(r.order);
      dispatch({ type: 'scan_ok', matched: r.matched });
      feedback.success();
      const line = r.order.items.find((i) => i.id === r.matched.itemId);
      const took = r.sticker ? `Took ${qty(r.sticker.taken)}, ${qty(r.sticker.remainingInBox)} left in the box` : r.matched.description;
      return { ok: true, title: took, message: line ? `${r.matched.description}: ${packedText(line)} packed` : undefined };
    } catch (e) {
      const code2 = e instanceof ApiError ? e.code : 'SCAN_FAILED';
      const msg = e instanceof ApiError ? e.message : errorMessage(e);
      const body = e instanceof ApiError ? e.body : {};
      dispatch({ type: 'scan_error', code: code2, message: msg, body });
      if (code2 === 'ORDER_NOT_BEING_PACKED' && /cancel/i.test(msg)) return { ok: false, title: 'Order cancelled', message: 'Stop packing' };
      feedback.error();
      const b = scanErrorBanner(code2, msg, body);
      return { ok: false, title: b.title, message: b.message };
    }
  };

  const failScan = (code: string, message: string, body = {}): ScanOutcome => {
    dispatch({ type: 'scan_error', code, message, body });
    feedback.error();
    const b = scanErrorBanner(code, message, body);
    return { ok: false, title: b.title, message: b.message };
  };

  /**
   * Every scan must be a box sticker: an order is never completed on loose barcodes. The lookup also gives the take sheet its numbers.
   * Quick scan only skips the sheet (the server then takes what the line needs, capped by the box).
   */
  const onCode = async (code: string): Promise<ScanOutcome | null> => {
    setOutcome(null);
    const session = scanSession.current;
    const itemId = scanItemId;
    const selectedLine = itemId ? o?.items.find((item) => item.id === itemId) : null;
    if (!itemId || !selectedLine) return failScan('WRONG_ITEM', 'Choose an order item before scanning its box sticker.');
    const prefs = settings();
    if (!prefs.isLoaded()) await prefs.load();
    if (session !== scanSession.current) return null;
    let view: QrView;
    try { view = await qrApi.get(code, id, itemId); } catch (e) {
      if (session !== scanSession.current) return null;
      if (e instanceof ApiError && e.code === 'UNKNOWN_QR') return failScan('UNKNOWN_QR', e.message);
      if (e instanceof ApiError) return failScan(e.code, e.message, e.body);
      return failScan('SCAN_FAILED', errorMessage(e));
    }
    if (session !== scanSession.current) return null;
    if (!qrMatchesItem(view, itemId, selectedLine.productId)) {
      return failScan('WRONG_ITEM', `${view.productName ?? view.sku ?? 'This box'} cannot be used for ${selectedLine.description}.`);
    }
    if (view.status === 'ACTIVE' && view.forOrder && !prefs.getQuickScan()) {
      setTakeValid(true);
      setTake({ view, itemId, value: initialTake(view.forOrder.suggested, view.remainingQty, view.forOrder.needed) });
      return null;
    }
    // Not usable (blank, void, empty, wrong item, line complete) or quick scan: the server decides and words the error
    return postScan(code, itemId);
  };

  const confirmTake = async () => {
    if (!take) return;
    const { view, value, itemId } = take;
    setBusy(true);
    const r = await postScan(view.code, itemId, value);
    setBusy(false);
    setTake(null);
    setTakeValid(true);
    setOutcome(r);
  };

  const tryReady = async () => {
    if (!o) return;
    const loose = looseLines(o.items);
    if (loose.length) {
      feedback.error();
      setError(`Packed without a sticker: ${loose.map((l) => l.description).join(', ')}. Undo it and scan the box sticker.`);
      return;
    }
    setError(null);
    if (canMarkReady(o.items)) { setConfirmReady(true); return; }
    // Tapped early: let the server say what is open (single source of truth)
    setBusy(true); setError(null);
    try { await ordersApi.ready(id); } catch (e) {
      if (e instanceof ApiError && e.code === 'INCOMPLETE_ORDER') { feedback.error(); setOpenList(openLinesFromError(e)); void q.refetch(); }
      else setError(errorMessage(e));
    } finally { setBusy(false); }
  };

  const doReady = async () => {
    setBusy(true); setError(null);
    try {
      await ordersApi.ready(id);
      void qc.invalidateQueries({ queryKey: ['orders'] });
      feedback.success();
      setConfirmReady(false);
      router.replace({ pathname: '/pack/done', params: { number: o?.number ?? '' } });
    } catch (e) {
      setConfirmReady(false);
      if (e instanceof ApiError && e.code === 'INCOMPLETE_ORDER') setOpenList(openLinesFromError(e));
      else if (e instanceof ApiError && e.code === 'ORDER_NOT_BEING_PACKED' && /cancel/i.test(e.message)) dispatch({ type: 'cancelled' });
      else setError(errorMessage(e));
      feedback.error();
      void q.refetch();
    } finally { setBusy(false); }
  };

  if (ps.cancelled) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.danger, padding: 24, paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24, justifyContent: 'space-between' }} accessibilityRole="alert">
        <View />
        <View style={{ gap: 12 }}>
          <T v="display" weight="bold" color={colors.white} style={{ fontSize: 44, lineHeight: 50 }}>ORDER CANCELLED</T>
          <T v="h2" weight="regular" color={colors.white}>Stop packing {o?.number ?? ''}. Put the items back.</T>
        </View>
        <Button label="Back to orders" variant="inverse" size="xl" onPress={() => { feedback.stopAll(); router.replace('/'); }} />
      </View>
    );
  }
  if (!o) return <Centered>
    <T color={colors.muted}>{q.error ? errorMessage(q.error) : 'Loading order…'}</T>
    {q.error ? <Button label="Try again" variant="primary" loading={q.isFetching} onPress={() => { void q.refetch(); }} /> : null}
    {q.error ? <Button label="Back to queue" onPress={() => router.replace('/')} /> : null}
  </Centered>;

  const mine = o.picker?.id === session?.user.id;
  const canOperate = o.status === 'PICKING' && mine && !ps.cancelled;
  const prog = orderProgress(o.items);
  const ready = canMarkReady(o.items);
  const line = o.items.find((i) => i.id === lineId) ?? null;
  const scanLine = o.items.find((i) => i.id === scanItemId) ?? null;
  const summary = readySummary(o.items);

  const takeLine = take?.view.forOrder ? o.items.find((i) => i.id === take.view.forOrder!.itemId) ?? null : null;
  const takeMax = take?.view.forOrder ? maxTake(take.view.remainingQty, take.view.forOrder.needed) : 0;
  const takeUnit = take?.view.baseUnit ?? takeLine?.baseUnit ?? '';
  const takeStep = quantityStepForUnit(takeUnit);
  const takePanel = take && take.view.forOrder ? (
    <PanelCard>
      <View style={{ gap: 2 }}>
        <T v="label" color={colors.muted}>Box {take.view.code}</T>
        <T v="h2">{take.view.productName}</T>
      </View>
      <View style={[card, { padding: 12, gap: 4, backgroundColor: colors.bg }]}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><T color={colors.text2}>In this box</T><T weight="bold">{qty(take.view.remainingQty)} {takeUnit}</T></View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><T color={colors.text2}>Order still needs</T><T weight="bold">{qty(take.view.forOrder.needed)} {takeUnit}</T></View>
      </View>
      <T weight="semibold" color={colors.text2}>Take</T>
      <QtyAdjust label="Take" unit={takeUnit} value={take.value} parse={(t) => parseTypedTake(t, takeMax, takeStep)} decimal={takeStep < 1} step={takeStep} onValidityChange={setTakeValid}
        onChange={(n) => setTake({ ...take, value: clampTake(n, takeMax) })} canDec={take.value > (takeStep === 1 ? 1 : MIN_TAKE_QTY)} canInc={take.value < takeMax} />
      <Button label={`Confirm: take ${qty(take.value)} ${takeUnit}`} variant="primary" size="xl" disabled={!takeValid} loading={busy} onPress={() => { void confirmTake(); }} />
      <Button label="Cancel" onPress={() => { setTakeValid(true); setTake(null); }} />
    </PanelCard>
  ) : null;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 16, paddingBottom: 12, backgroundColor: colors.surface, borderBottomWidth: hairline, borderBottomColor: colors.border, gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Leave packing" onPress={() => router.back()} hitSlop={8} style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center', marginLeft: -8 }}><X size={28} color={colors.text} /></Pressable>
          <View style={{ flex: 1 }}>
            <T weight="semibold" numberOfLines={1} style={{ fontSize: 22, lineHeight: 28 }}>{o.number}</T>
          </View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <T weight="medium" color={colors.text2} numberOfLines={1} style={{ flex: 1 }}>{o.customerName}</T>
          {o.isUrgent ? <Tag label="Urgent" tone="urgent" /> : null}
        </View>
        <View style={{ gap: 6 }}>
          <T weight="bold">{prog.finished} of {prog.total} lines</T>
          <ProgressBar value={prog.total ? prog.finished / prog.total : 0} height={10} />
        </View>
      </View>

      <FlatList
        data={o.items} keyExtractor={(i) => i.id}
        contentContainerStyle={{ padding: 16, gap: 10 }}
        ListHeaderComponent={
          <View style={{ gap: 10 }}>
            {!mine && o.status === 'PICKING' ? <Banner tone="urgent" title={`${o.picker?.name ?? 'Someone'} took over this order`} message="This order is read-only on your device. Return to the queue to choose another." /> : null}
            {o.notes ? <View style={[card, { padding: 14, gap: 4, backgroundColor: colors.urgentSoft, borderColor: colors.urgentBorder }]}><T v="label" color={colors.urgent}>Order notes</T><T weight="medium">{o.notes}</T></View> : null}
            {ps.banner ? (
              <Pressable onPress={() => dispatch({ type: 'dismiss_banner' })} accessibilityLabel="Dismiss error">
                <Banner tone="error" title={ps.banner.title} message={ps.banner.message} />
              </Pressable>
            ) : null}
            {error ? <Banner tone="error" title={error} /> : null}
          </View>
        }
        renderItem={({ item }) => <PackLine item={item} flashNonce={ps.flash?.itemId === item.id ? ps.flash.nonce : 0} onPress={() => { if (canOperate) setLineId(item.id); }} onScan={() => { if (canOperate) startLineScan(item.id); }} disabled={!canOperate} />}
      />

      <View style={{ padding: 16, paddingBottom: Math.max(insets.bottom, 16), gap: 10, backgroundColor: colors.surface, borderTopWidth: hairline, borderTopColor: colors.border }}>
        {!canOperate ? <Button label="Back to queue" variant="primary" size="xl" onPress={() => router.replace('/')} /> : <Button label="ORDER READY" variant={ready ? 'primary' : 'secondary'} disabled={!canOperate} loading={busy && !confirmReady} onPress={() => { void tryReady(); }} />}
      </View>

      <ScannerModal open={scanning} onClose={() => { scanSession.current += 1; setScanning(false); setScanItemId(null); setTake(null); setTakeValid(true); setOutcome(null); dispatch({ type: 'dismiss_banner' }); }} onCode={onCode} title={scanLine ? `Scan ${scanLine.description}` : 'Scan box stickers'}
        hint={scanLine ? `Only ${scanLine.sku} box stickers can be used here.` : 'Choose an order item before scanning.'} outcome={outcome} onOutcome={setOutcome} panel={takePanel}>
        {scanLine ? <T weight="semibold" color={colors.white} numberOfLines={1}>{scanLine.sku} · {qty(scanLine.baseQuantity)} {scanLine.baseUnit} needed</T> : null}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <T weight="bold" color={colors.white}>{prog.finished} of {prog.total} lines</T>
          <T color="#A1A1AA">{ps.scanCount} scanned</T>
        </View>
      </ScannerModal>

      <ReplaceStickerFlow open={replacing} onClose={() => { setReplacing(false); void q.refetch(); }} />

      {line && canOperate ? <LineSheet key={line.id} orderId={id} line={line} onClose={() => setLineId(null)} onOrder={setOrder} onReplace={() => { setLineId(null); setReplacing(true); }} /> : null}

      <Sheet open={confirmReady} onClose={() => setConfirmReady(false)} title="Order ready?">
        <T color={colors.text2}>{o.number} for {o.customerName}</T>
        <View style={[card, { padding: 14, gap: 6 }]}>
          <T weight="bold">{summary.packed.length} {summary.packed.length === 1 ? 'line' : 'lines'} fully packed</T>
          {summary.short.length ? <T weight="bold" color={colors.urgent}>{summary.short.length} {summary.short.length === 1 ? 'line' : 'lines'} short</T> : null}
          {summary.short.map((i) => <T key={i.id} v="small" color={colors.urgent}>{i.description}: {qty(i.pickedBase)} of {qty(i.baseQuantity)} {i.baseUnit} ({i.shortReason})</T>)}
        </View>
        {error ? <Banner tone="error" title={error} /> : null}
        <Button label="Order ready" variant="primary" size="xl" loading={busy} onPress={() => { void doReady(); }} />
        <Button label="Keep packing" onPress={() => setConfirmReady(false)} />
      </Sheet>

      <Sheet open={!!openList} onClose={() => setOpenList(null)} title="Not finished yet">
        <T color={colors.text2}>These lines still need packing, or mark them short.</T>
        {(openList ?? []).map((l) => (
          <View key={l.itemId} style={[card, { padding: 14, gap: 2, borderColor: colors.urgentBorder }]}>
            <T weight="semibold">{l.description}</T>
            <T color={colors.text2}>{l.sku}  ·  {qty(l.needed)} {l.unit} to go</T>
          </View>
        ))}
        <Button label="Back to packing" variant="primary" onPress={() => setOpenList(null)} />
      </Sheet>
    </View>
  );
}

/** One line: what was taken from which box (with Undo per pick), "Can't find all of it", and "Sticker damaged?". */
function LineSheet({ orderId, line, onClose, onOrder, onReplace }: { orderId: string; line: OrderItemView; onClose: () => void; onOrder: (o: OrderView) => void; onReplace: () => void }) {
  const [shortMode, setShortMode] = useState(false);
  const [reason, setReason] = useState<string | null>(null);
  const [other, setOther] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const state = lineState(line);
  const picks = line.picks.filter((p) => Number(p.quantity) > 0);

  const undo = async (pickId: string) => {
    setBusy(pickId); setError(null);
    try { onOrder(await ordersApi.undoPick(orderId, pickId)); feedback.success(); } catch (e) { feedback.error(); setError(errorMessage(e)); } finally { setBusy(null); }
  };
  const markShort = async () => {
    setBusy('short'); setError(null);
    try { onOrder(await ordersApi.short(orderId, line.id, reasonText!)); feedback.success(); onClose(); } catch (e) { feedback.error(); setError(errorMessage(e)); } finally { setBusy(null); }
  };
  const reasonText = reason === 'Other' ? other.trim() : reason;

  return (
    <Sheet open onClose={onClose} title={line.description}>
      <T color={colors.muted}>{line.sku}  ·  {needText(line)}</T>
      {!shortMode ? (
        <>
          <View style={[card, { padding: 14, gap: 4 }]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <T v="label" color={colors.muted}>Packed</T>
              <T v="h2" weight="bold" color={state === 'done' ? colors.accent : colors.text}>{packedText(line)}</T>
            </View>
            {picks.length === 0 ? <T color={colors.muted} style={{ paddingVertical: 8 }}>Nothing taken yet. Scan a box sticker.</T> : null}
            {picks.map((p) => (
              <View key={p.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, borderTopWidth: 1, borderTopColor: colors.border }}>
                <View style={{ flex: 1 }}>
                  <T weight="semibold" color={p.code ? colors.text : colors.danger}>{p.code ? pickLabel(p) : 'No sticker'}</T>
                  <T v="small" color={colors.muted}>{qty(p.quantity)} {line.baseUnit}</T>
                </View>
                <Button label="Undo" accessibilityLabel={`Undo ${pickLabel(p)}`} loading={busy === p.id} disabled={busy !== null} onPress={() => { void undo(p.id); }} style={{ minHeight: 48 }} />
              </View>
            ))}
          </View>
          {error ? <Banner tone="error" title={error} /> : null}
          {state !== 'done' ? <Button label="Can't find all of it" variant="secondary" onPress={() => setShortMode(true)} /> : null}
          <Button label="Sticker damaged?" variant="secondary" onPress={onReplace} />
        </>
      ) : (
        <>
          <T weight="semibold">Why is it short?</T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {SHORT_REASONS.map((r) => (
              <Pressable key={r} accessibilityRole="button" accessibilityState={{ selected: reason === r }} onPress={() => setReason(r)}
                style={{ minHeight: 52, paddingHorizontal: 18, borderRadius: radius, borderWidth: 2, borderColor: reason === r ? colors.accent : colors.borderStrong, backgroundColor: reason === r ? colors.accentSoft : colors.surface, justifyContent: 'center' }}>
                <T weight="semibold" color={reason === r ? colors.accent : colors.text}>{r}</T>
              </Pressable>
            ))}
          </View>
          {reason === 'Other' ? <Input label="Reason" value={other} onChangeText={setOther} placeholder="What happened?" /> : null}
          {error ? <Banner tone="error" title={error} /> : null}
          <Button label="Mark short" variant="danger" disabled={!reasonText || reasonText.length < 2} loading={busy === 'short'} onPress={() => { void markShort(); }} />
          <Button label="Back" onPress={() => setShortMode(false)} />
        </>
      )}
    </Sheet>
  );
}
