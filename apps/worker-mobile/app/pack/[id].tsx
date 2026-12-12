import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { OrderItemView, OrderView, QrView } from '@wholesaleos/contracts';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { CircleCheckBig, Megaphone, PackageX, ScanLine, Siren, StickyNote, Undo2 } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CurrentItem, ItemRow, ItemStrip } from '../../components/pack-line';
import { NumberPair, PanelCard, QtyAdjust } from '../../components/qty-adjust';
import { ReplaceStickerFlow } from '../../components/replace-sticker';
import { ScannerModal, type ScanOutcome } from '../../components/scanner';
import { Banner, Button, Centered, IconDot, Input, Sheet, T, TopBar } from '../../components/ui';
import { ApiError, errorMessage } from '../../lib/api/client';
import { openLinesFromError, type OpenLine } from '../../lib/api/errors';
import { ordersApi, qrApi } from '../../lib/api/endpoints';
import { useAuth } from '../../lib/auth';
import { useScreenAwake } from '../../lib/awake';
import { shortNumber } from '../../lib/format';
import { errorTitle, type MsgKey } from '../../lib/i18n';
import { canMarkReady, initialPackState, lineState, looseLines, orderProgress, packReducer, pickLabel, qrMatchesItem, qty, readySummary, scanErrorBanner } from '../../lib/packing';
import { onOrderEvent } from '../../lib/realtime';
import { settings, useLang, useT } from '../../lib/settings';
import { feedback } from '../../lib/sound';
import { clampTake, initialTake, maxTake, MIN_TAKE_QTY, parseTypedTake, quantityStepForUnit, takeToApi } from '../../lib/take';
import { colors, radius } from '../../lib/theme';

const SHORT_REASONS: { key: MsgKey; value: string }[] = [
  { key: 'reason.outOfStock', value: 'Out of stock' },
  { key: 'reason.damaged', value: 'Damaged' },
  { key: 'reason.notFound', value: 'Not found' },
];

/** First item still to pack, else the first one. */
const firstOpen = (items: OrderItemView[]) => items.find((i) => lineState(i) === 'open') ?? items[0] ?? null;

/**
 * Packing, one item at a time. The current item fills the screen: what it is, how many to take, how many are
 * packed. One big button scans its box sticker. When every item is packed the button turns green: Order ready.
 * Coloured blocks at the top show every item; tapping one jumps to it.
 */
export default function PackScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const insets = useSafeAreaInsets();
  const t = useT();
  const [lang] = useLang();
  const { session } = useAuth();
  useScreenAwake('packing'); // never let the screen sleep while packing
  const key = ['orders', 'detail', id];
  const q = useQuery({ queryKey: key, queryFn: () => ordersApi.get(id) });
  const [ps, dispatch] = useReducer(packReducer, initialPackState);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [lineSheet, setLineSheet] = useState(false);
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
  const current = useMemo(() => (o ? o.items.find((i) => i.id === currentId) ?? firstOpen(o.items) : null), [o, currentId]);

  /** Error text for the red screen: a short title in the worker's language; the server's detail only in English. */
  const errorOutcome = (code: string, message: string, body = {}): ScanOutcome => {
    const b = scanErrorBanner(code, message, body);
    return { ok: false, title: errorTitle(lang, code), message: lang === 'en' ? b.message : undefined };
  };

  const startScan = () => {
    if (!current) return;
    scanSession.current += 1;
    setTake(null);
    setTakeValid(true);
    setOutcome(null);
    setScanning(true);
  };
  const closeScanner = () => { scanSession.current += 1; setScanning(false); setTake(null); setTakeValid(true); setOutcome(null); dispatch({ type: 'dismiss_banner' }); };

  // Cancelled mid-packing: socket event, or the order refetched as CANCELLED
  useEffect(() => onOrderEvent((e) => { if (e.orderId === id && e.event === 'order.cancelled') dispatch({ type: 'cancelled' }); }), [id]);
  useEffect(() => { if (o?.status === 'CANCELLED') dispatch({ type: 'cancelled' }); }, [o?.status]);
  useEffect(() => {
    if (!session?.user.id || o?.status !== 'PICKING' || o.picker?.id === session.user.id) return;
    scanSession.current += 1;
    setScanning(false); setTake(null); setLineSheet(false); setConfirmReady(false); setReplacing(false);
  }, [o?.status, o?.picker?.id, session?.user.id]);
  useEffect(() => { if (ps.cancelled) { setScanning(false); setLineSheet(false); setConfirmReady(false); feedback.alarmBurst(); } return () => { if (ps.cancelled) feedback.stopAll(); }; }, [ps.cancelled]);

  // Only trust a status fetched after this screen opened: the cached copy may still say PENDING
  useEffect(() => { if (q.isFetchedAfterMount && o?.status === 'PENDING') router.replace('/orders'); }, [q.isFetchedAfterMount, o?.status, router]);

  /** POST the scan. quantity omitted: the server takes what the line needs, capped by the box. */
  const postScan = async (code: string, itemId: string, quantity?: number): Promise<ScanOutcome> => {
    try {
      const r = await ordersApi.scan(id, code, itemId, quantity === undefined ? undefined : takeToApi(quantity));
      setOrder(r.order);
      dispatch({ type: 'scan_ok', matched: r.matched });
      feedback.success();
      const line = r.order.items.find((i) => i.id === r.matched.itemId);
      // Line finished: move on to the next item so the worker never has to look for it
      if (line && lineState(line) !== 'open') {
        const next = r.order.items.find((i) => lineState(i) === 'open');
        if (next) setCurrentId(next.id);
      }
      const took = r.sticker ? t('scan.took', { n: qty(r.sticker.taken) }) : r.matched.description;
      return { ok: true, title: took, message: r.sticker ? t('scan.leftInBox', { n: qty(r.sticker.remainingInBox) }) : undefined };
    } catch (e) {
      const code2 = e instanceof ApiError ? e.code : 'SCAN_FAILED';
      const msg = e instanceof ApiError ? e.message : errorMessage(e);
      const body = e instanceof ApiError ? e.body : {};
      dispatch({ type: 'scan_error', code: code2, message: msg, body });
      if (code2 === 'ORDER_NOT_BEING_PACKED' && /cancel/i.test(msg)) return { ok: false, title: t('pack.cancelled') };
      feedback.error();
      return errorOutcome(code2, msg, body);
    }
  };

  const failScan = (code: string, message: string, body = {}): ScanOutcome => {
    dispatch({ type: 'scan_error', code, message, body });
    feedback.error();
    return errorOutcome(code, message, body);
  };

  /**
   * Every scan must be a box sticker: an order is never completed on loose barcodes. The lookup also gives the take sheet its numbers.
   * Quick scan only skips the sheet (the server then takes what the line needs, capped by the box).
   */
  const onCode = async (code: string): Promise<ScanOutcome | null> => {
    setOutcome(null);
    const session = scanSession.current;
    const itemId = current?.id;
    const selectedLine = itemId ? o?.items.find((item) => item.id === itemId) : null;
    if (!itemId || !selectedLine) return failScan('WRONG_ITEM', 'Choose an order item before scanning its box sticker.');
    const prefs = settings();
    if (!prefs.isLoaded()) await prefs.load();
    if (session !== scanSession.current) return null;
    let view: QrView;
    try { view = await qrApi.get(code, id, itemId); } catch (e) {
      if (session !== scanSession.current) return null;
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
      setError(`${t('err.NEEDS_STICKER')}: ${loose.map((l) => l.description).join(', ')}`);
      return;
    }
    setError(null);
    if (canMarkReady(o.items)) { setConfirmReady(true); return; }
    // Tapped early: let the server say what is open (single source of truth)
    setBusy(true);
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
        <View style={{ gap: 16, alignItems: 'center' }}>
          <PackageX size={140} color={colors.white} strokeWidth={1.8} />
          <T v="display" weight="bold" color={colors.white} align="center" style={{ fontSize: 42, lineHeight: 50 }}>{t('pack.cancelled')}</T>
          <T v="h2" weight="regular" color={colors.white} align="center">{t('pack.cancelledBody')}</T>
          {o ? <T v="title" weight="bold" color={colors.white}>{o.number}</T> : null}
        </View>
        <Button label={t('pack.backToOrders')} variant="inverse" size="xl" onPress={() => { feedback.stopAll(); router.replace('/orders'); }} />
      </View>
    );
  }
  if (!o || !current) return <Centered>
    <T v="h2" weight="regular" color={colors.muted} align="center">{q.error ? errorMessage(q.error) : t('misc.loading')}</T>
    {q.error ? <Button label={t('misc.retry')} variant="primary" size="xl" loading={q.isFetching} onPress={() => { void q.refetch(); }} style={{ alignSelf: 'stretch' }} /> : null}
    {q.error ? <Button label={t('pack.backToOrders')} size="xl" onPress={() => router.replace('/orders')} style={{ alignSelf: 'stretch' }} /> : null}
  </Centered>;

  const mine = o.picker?.id === session?.user.id;
  const canOperate = o.status === 'PICKING' && mine && !ps.cancelled;
  const prog = orderProgress(o.items);
  const ready = canMarkReady(o.items);
  const summary = readySummary(o.items);
  const currentIndex = o.items.findIndex((i) => i.id === current.id);
  const currentOpen = lineState(current) === 'open';

  const takeMax = take?.view.forOrder ? maxTake(take.view.remainingQty, take.view.forOrder.needed) : 0;
  const takeUnit = take?.view.baseUnit ?? current.baseUnit;
  const takeStep = quantityStepForUnit(takeUnit);
  const takePanel = take && take.view.forOrder ? (
    <PanelCard>
      <T v="h2" weight="bold" numberOfLines={2}>{take.view.productName}</T>
      <NumberPair left={{ label: t('take.inBox'), value: qty(take.view.remainingQty), unit: takeUnit }} right={{ label: t('take.stillNeed'), value: qty(take.view.forOrder.needed), unit: takeUnit }} />
      <T weight="bold" color={colors.text2} align="center">{t('take.take')}</T>
      <QtyAdjust label={t('take.take')} unit={takeUnit} value={take.value} parse={(v) => parseTypedTake(v, takeMax, takeStep)} decimal={takeStep < 1} step={takeStep} onValidityChange={setTakeValid}
        onChange={(n) => setTake({ ...take, value: clampTake(n, takeMax) })} canDec={take.value > (takeStep === 1 ? 1 : MIN_TAKE_QTY)} canInc={take.value < takeMax} />
      <Button label={t('take.ok', { n: `${qty(take.value)} ${takeUnit}` })} variant="ok" size="xl" icon={<CircleCheckBig size={30} color={colors.white} />} disabled={!takeValid} loading={busy} onPress={() => { void confirmTake(); }} />
      <Button label={t('orders.cancel')} onPress={() => { setTakeValid(true); setTake(null); }} />
    </PanelCard>
  ) : null;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <TopBar
        title={`${shortNumber(o.number)} · ${o.customerName}`}
        onBack={() => router.back()}
        right={o.isUrgent ? <View style={{ paddingHorizontal: 12 }}><Siren size={30} color={colors.urgentStrong} /></View> : undefined}
      />

      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 24 }}>
        <ItemStrip items={o.items} currentId={current.id} onPick={setCurrentId} />
        {!mine && o.status === 'PICKING' ? <Banner tone="urgent" title={t('pack.takenBy', { name: o.picker?.name ?? '' })} /> : null}
        {o.notes ? (
          <View style={{ flexDirection: 'row', gap: 12, padding: 14, borderRadius: radius, backgroundColor: colors.urgentSoft, borderWidth: 2, borderColor: colors.urgentBorder }}>
            <StickyNote size={30} color={colors.urgent} />
            <View style={{ flex: 1, gap: 2 }}>
              <T weight="bold" color={colors.urgent}>{t('pack.notes')}</T>
              <T weight="semibold" style={{ fontSize: 19, lineHeight: 26 }}>{o.notes}</T>
            </View>
          </View>
        ) : null}
        {ps.banner && !scanning ? (
          <Pressable onPress={() => dispatch({ type: 'dismiss_banner' })} accessibilityRole="alert">
            <Banner tone="error" title={errorTitle(lang, ps.banner.code)} message={lang === 'en' ? ps.banner.message : undefined} />
          </Pressable>
        ) : null}
        {error ? <Pressable onPress={() => setError(null)}><Banner tone="error" title={error} /></Pressable> : null}

        <CurrentItem item={current} index={currentIndex} total={o.items.length} flashNonce={ps.flash?.itemId === current.id ? ps.flash.nonce : 0} onOpen={() => { if (canOperate) setLineSheet(true); }} />

        {canOperate ? (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <SmallAction label={t('pack.boxes')} icon={<Undo2 size={28} color={colors.text2} />} onPress={() => setLineSheet(true)} />
            {currentOpen ? <SmallAction label={t('pack.short')} icon={<Megaphone size={28} color={colors.urgent} />} onPress={() => setLineSheet(true)} tone="urgent" /> : null}
          </View>
        ) : null}

        <T weight="bold" color={colors.muted} style={{ marginTop: 8 }}>{t('pack.allItems')}  ·  {prog.finished}/{prog.total}</T>
        {o.items.map((i) => <ItemRow key={i.id} item={i} current={i.id === current.id} onPress={() => setCurrentId(i.id)} />)}
      </ScrollView>

      <View style={{ padding: 16, paddingBottom: Math.max(insets.bottom, 16), backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border }}>
        {!canOperate ? <Button label={t('pack.backToOrders')} variant="primary" size="xl" onPress={() => router.replace('/orders')} />
          : ready ? <Button label={t('pack.ready')} variant="ok" size="xl" icon={<CircleCheckBig size={34} color={colors.white} />} loading={busy && !confirmReady} onPress={() => { void tryReady(); }} />
          : currentOpen ? <Button label={t('pack.scan')} variant="primary" size="xl" icon={<ScanLine size={34} color={colors.white} />} onPress={startScan} />
          : <Button label={t('pack.ready')} variant="secondary" size="xl" loading={busy && !confirmReady} onPress={() => { void tryReady(); }} />}
      </View>

      <ScannerModal open={scanning} onClose={closeScanner} onCode={onCode} title={current.description}
        outcome={outcome} onOutcome={setOutcome} panel={takePanel}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <View style={{ backgroundColor: colors.white, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6, flexShrink: 1 }}>
            <T weight="bold" numberOfLines={1} style={{ fontSize: 18 }}>{current.sku}</T>
          </View>
          <T weight="bold" color={colors.white} style={{ fontSize: 28 }}>{qty(current.pickedBase)}/{qty(current.baseQuantity)} {current.baseUnit}</T>
        </View>
      </ScannerModal>

      <ReplaceStickerFlow open={replacing} onClose={() => { setReplacing(false); void q.refetch(); }} />

      {lineSheet && canOperate ? <LineSheet key={current.id} orderId={id} line={current} onClose={() => setLineSheet(false)} onOrder={setOrder} onReplace={() => { setLineSheet(false); setReplacing(true); }} /> : null}

      <Sheet open={confirmReady} onClose={() => setConfirmReady(false)} title={t('pack.readyTitle')}>
        <View style={{ alignItems: 'center', gap: 8 }}>
          <IconDot color={colors.ok} size={96}><CircleCheckBig size={56} color={colors.white} /></IconDot>
          <T v="title" weight="bold">{o.number}</T>
          <T v="h2" weight="regular" color={colors.text2} align="center">{o.customerName}</T>
          <T v="h2" weight="bold" color={colors.ok}>{t('pack.doneLines', { n: summary.packed.length })}</T>
          {summary.short.length ? <T v="h2" weight="bold" color={colors.urgent}>{t('pack.shortLines', { n: summary.short.length })}</T> : null}
          {summary.short.map((i) => <T key={i.id} color={colors.urgent} align="center">{i.description}: {qty(i.pickedBase)}/{qty(i.baseQuantity)} {i.baseUnit}</T>)}
        </View>
        {error ? <Banner tone="error" title={error} /> : null}
        <Button label={t('pack.readyYes')} variant="ok" size="xl" icon={<CircleCheckBig size={30} color={colors.white} />} loading={busy} onPress={() => { void doReady(); }} />
        <Button label={t('pack.readyNo')} size="xl" onPress={() => setConfirmReady(false)} />
      </Sheet>

      <Sheet open={!!openList} onClose={() => setOpenList(null)} title={t('pack.notFinished')}>
        <T v="h2" weight="regular" color={colors.text2}>{t('pack.notFinishedBody')}</T>
        {(openList ?? []).map((l) => (
          <Pressable key={l.itemId} accessibilityRole="button" onPress={() => { setCurrentId(l.itemId); setOpenList(null); }}
            style={{ padding: 14, gap: 2, borderRadius: radius, borderWidth: 2, borderColor: colors.urgentBorder, backgroundColor: colors.urgentSoft }}>
            <T weight="bold" style={{ fontSize: 19 }}>{l.description}</T>
            <T weight="semibold" color={colors.urgent}>{l.sku}  ·  {qty(l.needed)} {l.unit}</T>
          </Pressable>
        ))}
        <Button label={t('pack.back')} variant="primary" size="xl" onPress={() => setOpenList(null)} />
      </Sheet>
    </View>
  );
}

function SmallAction({ label, icon, onPress, tone }: { label: string; icon: React.ReactNode; onPress: () => void; tone?: 'urgent' }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
      style={({ pressed }) => ({ flex: 1, minHeight: 72, borderRadius: radius, borderWidth: 2, borderColor: tone === 'urgent' ? colors.urgentBorder : colors.border, backgroundColor: pressed ? colors.pressed : tone === 'urgent' ? colors.urgentSoft : colors.surface, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 10 })}>
      {icon}
      <T weight="bold" color={tone === 'urgent' ? colors.urgent : colors.text2} numberOfLines={2} style={{ flexShrink: 1 }}>{label}</T>
    </Pressable>
  );
}

/** One item: boxes taken (with Undo per box), "Not enough" with a reason, and "Sticker torn". */
function LineSheet({ orderId, line, onClose, onOrder, onReplace }: { orderId: string; line: OrderItemView; onClose: () => void; onOrder: (o: OrderView) => void; onReplace: () => void }) {
  const t = useT();
  const [shortMode, setShortMode] = useState(false);
  const [reason, setReason] = useState<string | null>(null);
  const [other, setOther] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const state = lineState(line);
  const picks = line.picks.filter((p) => Number(p.quantity) > 0);
  const reasonText = reason === 'Other' ? other.trim() : reason;

  const undo = async (pickId: string) => {
    setBusy(pickId); setError(null);
    try { onOrder(await ordersApi.undoPick(orderId, pickId)); feedback.success(); } catch (e) { feedback.error(); setError(errorMessage(e)); } finally { setBusy(null); }
  };
  const markShort = async () => {
    setBusy('short'); setError(null);
    try { onOrder(await ordersApi.short(orderId, line.id, reasonText!)); feedback.success(); onClose(); } catch (e) { feedback.error(); setError(errorMessage(e)); } finally { setBusy(null); }
  };

  return (
    <Sheet open onClose={onClose} title={line.description}>
      <T weight="bold" color={colors.muted}>{line.sku}</T>
      {!shortMode ? (
        <>
          <T v="h2" weight="bold">{t('pack.boxes')}</T>
          {picks.length === 0 ? <T v="h2" weight="regular" color={colors.muted}>{t('pack.noBoxes')}</T> : null}
          {picks.map((p) => (
            <View key={p.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 72, padding: 12, borderRadius: radius, backgroundColor: p.code ? colors.okSoft : colors.dangerSoft }}>
              <View style={{ flex: 1 }}>
                <T weight="bold" style={{ fontSize: 26 }}>{qty(p.quantity)} {line.baseUnit}</T>
                <T v="small" weight="semibold" color={p.code ? colors.muted : colors.danger}>{pickLabel(p)}</T>
              </View>
              <Button label={t('pack.undo')} accessibilityLabel={`${t('pack.undo')} ${pickLabel(p)}`} icon={<Undo2 size={24} color={colors.text} />} loading={busy === p.id} disabled={busy !== null} onPress={() => { void undo(p.id); }} />
            </View>
          ))}
          {error ? <Banner tone="error" title={error} /> : null}
          {state !== 'done' ? <Button label={t('pack.short')} variant="urgent" size="xl" icon={<Megaphone size={28} color={colors.white} />} onPress={() => setShortMode(true)} /> : null}
          <Button label={t('pack.damaged')} size="xl" onPress={onReplace} />
          <Button label={t('pack.back')} variant="ghost" onPress={onClose} />
        </>
      ) : (
        <>
          <T v="h2" weight="bold">{t('pack.shortTitle')}</T>
          {SHORT_REASONS.map((r) => (
            <Pressable key={r.value} accessibilityRole="button" accessibilityState={{ selected: reason === r.value }} onPress={() => setReason(r.value)}
              style={{ minHeight: 72, paddingHorizontal: 18, borderRadius: radius, borderWidth: 3, borderColor: reason === r.value ? colors.urgentStrong : colors.border, backgroundColor: reason === r.value ? colors.urgentSoft : colors.surface, justifyContent: 'center' }}>
              <T v="h2" weight="bold" color={reason === r.value ? colors.urgent : colors.text}>{t(r.key)}</T>
            </Pressable>
          ))}
          <Pressable accessibilityRole="button" accessibilityState={{ selected: reason === 'Other' }} onPress={() => setReason('Other')}
            style={{ minHeight: 56, paddingHorizontal: 18, borderRadius: radius, borderWidth: 2, borderColor: reason === 'Other' ? colors.urgentStrong : colors.border, justifyContent: 'center' }}>
            <T weight="semibold" color={colors.text2}>…</T>
          </Pressable>
          {reason === 'Other' ? <Input value={other} onChangeText={setOther} placeholder="…" /> : null}
          {error ? <Banner tone="error" title={error} /> : null}
          <Button label={t('pack.shortDone')} variant="urgent" size="xl" disabled={!reasonText || reasonText.length < 2} loading={busy === 'short'} onPress={() => { void markShort(); }} />
          <Button label={t('pack.back')} size="xl" onPress={() => setShortMode(false)} />
        </>
      )}
    </Sheet>
  );
}
