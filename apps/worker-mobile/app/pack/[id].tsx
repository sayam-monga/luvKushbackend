import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { OrderItemView, OrderView } from '@wholesaleos/contracts';
import { useScreenAwake } from '../../lib/awake';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Minus, Plus, ScanLine, X } from 'lucide-react-native';
import { useCallback, useEffect, useReducer, useState } from 'react';
import { FlatList, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PackLine } from '../../components/pack-line';
import { ScannerModal } from '../../components/scanner';
import { Banner, Button, card, Centered, Input, Sheet, T, Tag, ProgressBar } from '../../components/ui';
import { ApiError, errorMessage } from '../../lib/api/client';
import { openLinesFromError, type OpenLine } from '../../lib/api/errors';
import { ordersApi } from '../../lib/api/endpoints';
import { useAuth } from '../../lib/auth';
import { canMarkReady, initialPackState, lineState, orderProgress, packReducer, qty, readySummary, scanErrorBanner } from '../../lib/packing';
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
  const [confirmReady, setConfirmReady] = useState(false);
  const [openList, setOpenList] = useState<OpenLine[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const o = q.data;

  const setOrder = useCallback((next: OrderView) => qc.setQueryData(key, next), [qc, id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cancelled mid-packing: socket event, or the order refetched as CANCELLED
  useEffect(() => onOrderEvent((e) => { if (e.orderId === id && e.event === 'order.cancelled') dispatch({ type: 'cancelled' }); }), [id]);
  useEffect(() => { if (o?.status === 'CANCELLED') dispatch({ type: 'cancelled' }); }, [o?.status]);
  useEffect(() => { if (ps.cancelled) { setScanning(false); setLineId(null); setConfirmReady(false); feedback.alarmBurst(); } return () => { if (ps.cancelled) feedback.stopAll(); }; }, [ps.cancelled]);

  // Not mine / not active: leave this screen in a sensible way
  // Only trust a status fetched after this screen opened: the cached copy from the detail screen may still say PENDING
  useEffect(() => { if (q.isFetchedAfterMount && o?.status === 'PENDING') router.replace(`/order/${id}`); }, [q.isFetchedAfterMount, o?.status, id, router]);

  const onCode = async (code: string) => {
    try {
      const r = await ordersApi.scan(id, code);
      setOrder(r.order);
      dispatch({ type: 'scan_ok', matched: r.matched });
      feedback.success();
      const line = r.order.items.find((i) => i.id === r.matched.itemId);
      return { ok: true, title: r.matched.description, message: line ? `${qty(line.pickedQuantity)} of ${qty(line.quantity)} ${line.unitCode} packed` : undefined };
    } catch (e) {
      const code2 = e instanceof ApiError ? e.code : 'SCAN_FAILED';
      const msg = e instanceof ApiError ? e.message : errorMessage(e);
      dispatch({ type: 'scan_error', code: code2, message: msg });
      if (code2 === 'ORDER_NOT_BEING_PACKED' && /cancel/i.test(msg)) return { ok: false, title: 'Order cancelled', message: 'Stop packing' };
      feedback.error();
      const b = scanErrorBanner(code2, msg);
      return { ok: false, title: b.title, message: b.message };
    }
  };

  const tryReady = async () => {
    if (!o) return;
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
  if (!o) return <Centered><T color={colors.muted}>{q.error ? errorMessage(q.error) : 'Loading'}</T>{q.error ? <Button label="Back" onPress={() => router.back()} /> : null}</Centered>;

  const mine = o.picker?.id === session?.user.id;
  const prog = orderProgress(o.items);
  const ready = canMarkReady(o.items);
  const line = o.items.find((i) => i.id === lineId) ?? null;
  const summary = readySummary(o.items);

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
            {!mine && o.status === 'PICKING' ? <Banner tone="urgent" title={`${o.picker?.name ?? 'Someone'} took over this order`} message="Your scans will be rejected. Go back to the queue." /> : null}
            {o.notes ? <View style={[card, { padding: 14, gap: 4, backgroundColor: colors.urgentSoft, borderColor: colors.urgentBorder }]}><T v="label" color={colors.urgent}>Order notes</T><T weight="medium">{o.notes}</T></View> : null}
            {ps.banner ? (
              <Pressable onPress={() => dispatch({ type: 'dismiss_banner' })} accessibilityLabel="Dismiss error">
                <Banner tone="error" title={ps.banner.title} message={ps.banner.message} />
              </Pressable>
            ) : null}
            {error ? <Banner tone="error" title={error} /> : null}
          </View>
        }
        renderItem={({ item }) => <PackLine item={item} flashNonce={ps.flash?.itemId === item.id ? ps.flash.nonce : 0} onPress={() => setLineId(item.id)} />}
      />

      <View style={{ padding: 16, paddingBottom: Math.max(insets.bottom, 16), gap: 10, backgroundColor: colors.surface, borderTopWidth: hairline, borderTopColor: colors.border }}>
        <Button label="SCAN" variant="primary" size="xl" icon={<ScanLine size={30} color={colors.white} />} onPress={() => setScanning(true)} />
        <Button label="ORDER READY" variant={ready ? 'primary' : 'secondary'} loading={busy && !confirmReady} onPress={() => { void tryReady(); }} />
      </View>

      <ScannerModal open={scanning} onClose={() => { setScanning(false); dispatch({ type: 'dismiss_banner' }); }} onCode={onCode} title="Scan items">
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <T weight="bold" color={colors.white}>{prog.finished} of {prog.total} lines</T>
          <T color="#A1A1AA">{ps.scanCount} scanned</T>
        </View>
      </ScannerModal>

      {line ? <LineSheet key={line.id} orderId={id} line={line} onClose={() => setLineId(null)} onOrder={setOrder} /> : null}

      <Sheet open={confirmReady} onClose={() => setConfirmReady(false)} title="Order ready?">
        <T color={colors.text2}>{o.number} for {o.customerName}</T>
        <View style={[card, { padding: 14, gap: 6 }]}>
          <T weight="bold">{summary.packed.length} {summary.packed.length === 1 ? 'line' : 'lines'} fully packed</T>
          {summary.short.length ? <T weight="bold" color={colors.urgent}>{summary.short.length} {summary.short.length === 1 ? 'line' : 'lines'} short</T> : null}
          {summary.short.map((i) => <T key={i.id} v="small" color={colors.urgent}>{i.description}: {qty(i.pickedQuantity)} of {qty(i.quantity)} {i.unitCode} ({i.shortReason})</T>)}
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

/** Manual count (stepper or typed) and "Can't find all of it" for one line. */
function LineSheet({ orderId, line, onClose, onOrder }: { orderId: string; line: OrderItemView; onClose: () => void; onOrder: (o: OrderView) => void }) {
  const need = Number(line.quantity);
  const [value, setValue] = useState(Number(line.pickedQuantity));
  const [typed, setTyped] = useState(String(Number(line.pickedQuantity)));
  const [shortMode, setShortMode] = useState(false);
  const [reason, setReason] = useState<string | null>(null);
  const [other, setOther] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const clamp = (n: number) => Math.max(0, Math.min(need, Math.floor(n)));
  const set = (n: number) => { const v = clamp(n); setValue(v); setTyped(String(v)); };
  const state = lineState(line);

  const run = async (fn: () => Promise<OrderView>) => {
    setBusy(true); setError(null);
    try { onOrder(await fn()); feedback.success(); onClose(); } catch (e) { feedback.error(); setError(errorMessage(e)); } finally { setBusy(false); }
  };
  const reasonText = reason === 'Other' ? other.trim() : reason;

  return (
    <Sheet open onClose={onClose} title={line.description}>
      <T color={colors.muted}>{line.sku}  ·  Pack {qty(need)} {line.unitCode}</T>
      {!shortMode ? (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <Pressable accessibilityRole="button" accessibilityLabel="Fewer" onPress={() => set(value - 1)} style={stepper}><Minus size={32} color={colors.text} /></Pressable>
            <View style={{ alignItems: 'center' }}>
              <T v="display" weight="bold" style={{ fontSize: 56, lineHeight: 60 }}>{value}</T>
              <T color={colors.muted}>of {qty(need)} {line.unitCode}</T>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="More" onPress={() => set(value + 1)} style={stepper}><Plus size={32} color={colors.text} /></Pressable>
          </View>
          <Input label="Type count" value={typed} keyboardType="number-pad" onChangeText={(t) => { setTyped(t.replace(/[^0-9]/g, '')); if (t) setValue(clamp(Number(t.replace(/[^0-9]/g, '')))); }} />
          {error ? <Banner tone="error" title={error} /> : null}
          <Button label={`Save ${value} ${line.unitCode} packed`} variant="primary" loading={busy} disabled={value === Number(line.pickedQuantity)} onPress={() => { void run(() => ordersApi.setPicked(orderId, line.id, value)); }} />
          {state !== 'done' ? <Button label="Can't find all of it" variant="secondary" onPress={() => setShortMode(true)} /> : null}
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
          <Button label="Mark short" variant="danger" disabled={!reasonText || reasonText.length < 2} loading={busy} onPress={() => { void run(() => ordersApi.short(orderId, line.id, reasonText!)); }} />
          <Button label="Back" onPress={() => setShortMode(false)} />
        </>
      )}
    </Sheet>
  );
}

const stepper = { width: 80, height: 80, borderRadius: radius, borderWidth: 2, borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface } as const;
