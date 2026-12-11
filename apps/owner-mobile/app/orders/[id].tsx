import type { OrderItemView, OrderView, QrView } from '@wholesaleos/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { OrderStatusBadge } from '../../components/order-status';
import { ScannerModal } from '../../components/scanner';
import { Banner, Button, Card, Check, ErrorBanner, ErrorState, Field, Input, Loading, Money, Row, Screen, SectionTitle, Sheet, T } from '../../components/ui';
import { ordersApi, qrApi } from '../../lib/api/endpoints';
import { ApiError, errorMessage } from '../../lib/api/errors';
import { useAuth } from '../../lib/auth';
import { dateTime, money, num, qty } from '../../lib/format';
import { haptic } from '../../lib/haptics';
import { boxProblem, clampQuantity, initialTake, looksLikeSticker, parseStickerCode, problemMessage, stickerError, takeLimit, tookMessage } from '../../lib/stickers';
import { colors, hairline } from '../../lib/theme';

const EVENT_LABEL: Record<string, string> = {
  CREATED: 'Sent to warehouse', PICKING_STARTED: 'Packing started', READY: 'Ready', CANCELLED: 'Cancelled', INVOICED: 'Billed', SHORT: 'Reported short', TAKEN_OVER: 'Packing taken over',
};

function PackLine({ it, busy, onScan, onLoose, onShort, onUndo }: {
  it: OrderItemView; busy: boolean; onScan: () => void; onLoose: () => void; onShort: () => void; onUndo: (pickId: string) => void;
}) {
  const done = num(it.pickedBase) >= num(it.baseQuantity);
  const sameUnit = it.unitCode === it.baseUnit;
  return (
    <View style={{ paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: hairline, borderBottomColor: colors.border }}>
      <View style={{ flexDirection: 'row' }}>
        <View style={{ flex: 1, paddingRight: 8 }}>
          <T weight="medium">{it.description}</T>
          <T v="caption" color={colors.muted}>{sameUnit ? it.sku : `${it.sku} · ordered ${qty(it.quantity)} ${it.unitCode}`}</T>
        </View>
        <T weight="semibold" num color={it.isShort ? colors.danger : done ? colors.success : colors.text}>{`${qty(it.pickedBase)} / ${qty(it.baseQuantity)} ${it.baseUnit}`}</T>
      </View>
      {it.isShort ? <T v="small" color={colors.danger} style={{ marginTop: 4 }}>{`Short: ${it.shortReason ?? ''}`}</T> : null}
      {it.picks.map((p) => (
        <View key={p.id} style={{ flexDirection: 'row', alignItems: 'center', marginTop: 8, minHeight: 32 }}>
          <T v="small" color={colors.text2} num style={{ flex: 1 }}>{`${p.code ?? 'Loose stock'}  ·  ${qty(p.quantity)} ${it.baseUnit}`}</T>
          <Pressable disabled={busy} onPress={() => onUndo(p.id)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Undo ${qty(p.quantity)} from ${p.code ?? 'loose stock'}`} style={{ paddingHorizontal: 8, minHeight: 32, justifyContent: 'center' }}>
            <T v="small" weight="medium" color={colors.accent}>Undo</T>
          </Pressable>
        </View>
      ))}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
        <Button small variant="primary" label="Scan box" disabled={busy || done} onPress={onScan} />
        <Button small label="Pack loose" disabled={busy || done} onPress={onLoose} />
        <Button small variant="danger" label="Short" disabled={busy || done} onPress={onShort} />
      </View>
    </View>
  );
}

export default function OrderDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const { can, session } = useAuth();
  const q = useQuery({ queryKey: ['orders', 'detail', id], queryFn: () => ordersApi.get(id) });
  const [scanning, setScanning] = useState(false);
  const [dialog, setDialog] = useState<'cancel' | 'short' | 'bill' | null>(null);
  const [reason, setReason] = useState('');
  const [shortItem, setShortItem] = useState<OrderItemView | null>(null);
  const [postBill, setPostBill] = useState(false);
  const [takeover, setTakeover] = useState(false);
  // Packing from a box: the box looked up for this order, the quantity being typed, and the outcome once taken
  const [box, setBox] = useState<QrView | null>(null);
  const [takeText, setTakeText] = useState('');
  const [took, setTook] = useState<string | null>(null);
  const [lastTook, setLastTook] = useState<string | null>(null);
  const [looseItem, setLooseItem] = useState<OrderItemView | null>(null);
  const [looseText, setLooseText] = useState('');

  const apply = (o: OrderView) => {
    qc.setQueryData(['orders', 'detail', id], o);
    for (const k of ['orders', 'dashboard']) void qc.invalidateQueries({ queryKey: [k], exact: false });
    void qc.invalidateQueries({ queryKey: ['orders', 'detail', id] });
  };
  const start = useMutation({ mutationFn: () => ordersApi.start(id, takeover), onSuccess: (o) => { haptic.success(); setTakeover(false); apply(o); },
    onError: (e) => { if (e instanceof ApiError && e.code === 'ORDER_BEING_PACKED') setTakeover(true); } });
  const setPicked = useMutation({ mutationFn: (v: { itemId: string; quantity: string }) => ordersApi.setPicked(id, v.itemId, v.quantity), onSuccess: (o) => { setLooseItem(null); apply(o); } });
  const undo = useMutation({ mutationFn: (pickId: string) => ordersApi.undoPick(id, pickId), onSuccess: (o) => { haptic.warning(); setLastTook(null); apply(o); } });
  const take = useMutation({
    mutationFn: (v: { code: string; quantity: string }) => ordersApi.scan(id, v.code, v.quantity),
    onSuccess: (r) => {
      haptic.success();
      apply(r.order);
      for (const k of ['stock', 'recon', 'stickers']) void qc.invalidateQueries({ queryKey: [k] });
      const msg = r.sticker ? tookMessage(r.sticker.taken, r.sticker.remainingInBox, r.order.items.find((i) => i.id === r.matched.itemId)?.baseUnit ?? '') : `Counted ${r.matched.description}`;
      setTook(msg); setLastTook(msg);
    },
  });
  const short = useMutation({ mutationFn: () => ordersApi.short(id, shortItem!.id, reason.trim()), onSuccess: (o) => { haptic.warning(); setDialog(null); setReason(''); apply(o); } });
  const ready = useMutation({ mutationFn: () => ordersApi.ready(id), onSuccess: (o) => { haptic.success(); apply(o); } });
  const cancel = useMutation({ mutationFn: () => ordersApi.cancel(id, reason.trim()), onSuccess: (o) => { haptic.success(); setDialog(null); setReason(''); apply(o); } });
  const bill = useMutation({
    mutationFn: () => ordersApi.invoice(id, postBill),
    onSuccess: (inv) => {
      haptic.success();
      for (const k of ['invoices', 'dashboard', 'stock', 'ledger', 'outstanding', 'outstanding-report', 'orders']) void qc.invalidateQueries({ queryKey: [k] });
      setDialog(null);
      router.replace(`/invoices/${inv.id}`);
    },
  });

  if (q.isLoading) return <Screen><Loading /></Screen>;
  if (q.isError) return <Screen><Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card></Screen>;
  const o = q.data!;
  const mine = o.picker?.id === session?.user.id;
  const packing = o.status === 'PICKING' && mine;
  const canPick = can('warehouse.pick');
  const allDone = o.items.every((i) => i.isShort || num(i.pickedBase) >= num(i.baseQuantity));

  const takeMax = box ? takeLimit(box.remainingQty, box.forOrder?.needed) : 0;
  const takeClamp = clampQuantity(takeText, takeMax);

  const footer = (() => {
    if (o.status === 'PENDING' && canPick) return <Button label="Pack it myself" variant="primary" loading={start.isPending} onPress={() => start.mutate()} />;
    if (packing) return (
      <View style={{ gap: 10 }}>
        <Button label="Scan a box" onPress={() => setScanning(true)} />
        <Button label="Order ready" variant="primary" loading={ready.isPending} onPress={() => ready.mutate()} />
      </View>
    );
    if (o.status === 'READY' && can('invoice.create')) return <Button label="Create bill" variant="primary" onPress={() => { bill.reset(); setPostBill(false); setDialog('bill'); }} />;
    return undefined;
  })();

  return (
    <Screen onRefresh={() => q.refetch()} footer={footer}>
      <Stack.Screen options={{ title: o.number }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <OrderStatusBadge status={o.status} urgent={o.isUrgent} />
        <T weight="medium">{o.customerName}</T>
      </View>
      <T v="small" color={colors.muted} style={{ marginTop: 4 }}>
        {`${dateTime(o.createdAt)}${o.createdBy ? ` · by ${o.createdBy.name}` : ''}${o.picker ? ` · packing: ${o.picker.name}` : ''}`}
      </T>
      <View style={{ marginTop: 12 }}>
        {o.status === 'CANCELLED' && <Banner tone="red" title="Cancelled">{o.cancelReason ?? ''}</Banner>}
        {o.status === 'PICKING' && !mine && <Banner tone="gray">{`${o.picker?.name ?? 'Someone'} is packing this order.`}</Banner>}
        {o.notes ? <Banner tone="gray" title="Note">{o.notes}</Banner> : null}
        {takeover && <Banner tone="amber" title="Already being packed">Someone else started this order. You can take it over.</Banner>}
        {takeover && <View style={{ marginBottom: 12 }}><Button label="Take over packing" variant="primary" loading={start.isPending} onPress={() => start.mutate()} /></View>}
        {lastTook && packing ? <Banner tone="green">{lastTook}</Banner> : null}
        {!takeover && <ErrorBanner error={start.error ?? setPicked.error ?? undo.error ?? ready.error} />}
      </View>

      <SectionTitle right={<T v="small" num color={colors.muted}>{`${o.itemsPicked} of ${o.itemsTotal} packed`}</T>}>Items</SectionTitle>
      <Card>
        {o.items.map((it) => packing ? (
          <PackLine key={it.id} it={it} busy={setPicked.isPending || undo.isPending}
            onScan={() => setScanning(true)}
            onLoose={() => { setPicked.reset(); setLooseItem(it); setLooseText(String(num(it.quantity))); }}
            onUndo={(pickId) => undo.mutate(pickId)}
            onShort={() => { setShortItem(it); setReason(''); short.reset(); setDialog('short'); }} />
        ) : (
          <Row key={it.id} title={it.description}
            subtitle={`${it.sku}${it.isShort ? ` · Short: ${it.shortReason ?? ''}` : ''}`}
            right={<T weight="medium" num>{`${qty(it.pickedQuantity)} / ${qty(it.quantity)} ${it.unitCode}`}</T>}
            rightSub={it.lineTotal ? <Money value={it.lineTotal} v="caption" color={colors.muted} /> : undefined} />
        ))}
      </Card>
      {o.subtotal ? <T v="small" color={colors.muted} style={{ marginTop: 8 }}>{`Items total before tax and round-off: ${money(o.subtotal)} (estimate until billed)`}</T> : null}
      {packing && !allDone ? <T v="caption" color={colors.muted} style={{ marginTop: 8 }}>Scan the sticker on each box and choose how many to take. Pack loose only for stock with no sticker. Mark an item Short if there is not enough stock.</T> : null}

      {o.invoiceId ? <View style={{ marginTop: 16 }}><Button label="Open bill" onPress={() => router.push(`/invoices/${o.invoiceId}`)} /></View> : null}
      {(o.status === 'PENDING' || o.status === 'PICKING' || o.status === 'READY') && can('order.cancel') && (
        <View style={{ marginTop: 16 }}><Button label="Cancel order" variant="danger" onPress={() => { cancel.reset(); setReason(''); setDialog('cancel'); }} /></View>
      )}

      {o.events.length > 0 && (
        <>
          <SectionTitle>History</SectionTitle>
          <Card>
            {[...o.events].reverse().map((e, i, a) => <Row key={`${e.type}-${e.at}-${i}`} title={EVENT_LABEL[e.type.toUpperCase()] ?? e.type.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())} subtitle={`${dateTime(e.at)}${e.by ? ` · ${e.by}` : ''}`} last={i === a.length - 1} />)}
          </Card>
        </>
      )}

      <ScannerModal open={scanning} onClose={() => setScanning(false)} title={`Scan a box for ${o.number}`}
        onCode={async (raw) => {
          const code = parseStickerCode(raw);
          try {
            const v = await qrApi.get(code, id);
            const problem = boxProblem(v, o.items);
            if (problem) return { ok: false, message: problemMessage(problem) };
            const limit = takeLimit(v.remainingQty, v.forOrder?.needed);
            take.reset(); setTook(null); setBox(v);
            setTakeText(initialTake(v.forOrder?.suggested, limit));
            return { ok: true, message: `${v.code} found` };
          } catch (e) {
            // Not a registered sticker: a product barcode counts loose stock, or the server explains why not
            if (e instanceof ApiError && e.code === 'UNKNOWN_QR' && !looksLikeSticker(raw)) {
              try { const r = await ordersApi.scan(id, raw.trim()); apply(r.order); haptic.success(); return { ok: true, message: `Counted 1 loose: ${r.matched.description}` }; }
              catch (e2) { return { ok: false, message: stickerError(e2) }; }
            }
            return { ok: false, message: stickerError(e) };
          }
        }} />

      <Sheet open={!!box} onClose={() => setBox(null)} title={took ? 'Taken' : `Take from ${box?.code ?? ''}`}
        footer={took ? (
          <><Button label="Done" flex onPress={() => setBox(null)} /><Button label="Scan next box" variant="primary" flex onPress={() => { setBox(null); setScanning(true); }} /></>
        ) : (
          <><Button label="Cancel" flex onPress={() => setBox(null)} /><Button label={takeClamp.value ? `Take ${qty(takeClamp.value)}` : 'Take'} variant="primary" flex disabled={takeClamp.value === null} loading={take.isPending} onPress={() => { if (box && takeClamp.value) take.mutate({ code: box.code, quantity: String(takeClamp.value) }); }} /></>
        )}>
        {box ? (
          <>
            <T weight="semibold">{box.productName}</T>
            <T v="small" color={colors.muted}>{box.sku}</T>
            {took ? (
              <View style={{ marginTop: 12 }}><Banner tone="green" title={took} /></View>
            ) : (
              <>
                <View style={{ marginTop: 12, gap: 2 }}>
                  <T color={colors.text2} num>{`In this box: ${qty(box.remainingQty)} ${box.baseUnit ?? ''}`}</T>
                  {box.forOrder ? <T color={colors.text2} num>{`Order still needs: ${qty(box.forOrder.needed)} ${box.baseUnit ?? ''}`}</T> : null}
                </View>
                <View style={{ marginTop: 12 }}>
                  <Field label={`Take (${box.baseUnit ?? ''})`} hint={takeClamp.capped ? `Capped at ${qty(takeMax)}, the most this box or the order allows.` : `Up to ${qty(takeMax)}`}>
                    <Input value={takeText} onChangeText={setTakeText} numeric big keyboardType="decimal-pad" accessibilityLabel="Quantity to take" />
                  </Field>
                </View>
                {take.error ? <Banner tone="red">{stickerError(take.error)}</Banner> : null}
              </>
            )}
          </>
        ) : null}
      </Sheet>

      <Sheet open={!!looseItem} onClose={() => setLooseItem(null)} title="Pack loose (no sticker)"
        footer={<><Button label="Cancel" flex onPress={() => setLooseItem(null)} /><Button label="Save count" variant="primary" flex loading={setPicked.isPending} disabled={looseText.trim() === '' || !(Number(looseText) >= 0)} onPress={() => setPicked.mutate({ itemId: looseItem!.id, quantity: looseText.trim() })} /></>}>
        <T weight="semibold">{looseItem?.description}</T>
        <T color={colors.text2} style={{ marginVertical: 8 }}>Use this only for stock that has no sticker. Boxes with stickers must be scanned.</T>
        <Field label={`Total packed so far (${looseItem?.unitCode ?? ''})`} hint={`Ordered ${qty(looseItem?.quantity)} ${looseItem?.unitCode ?? ''}`}>
          <Input value={looseText} onChangeText={setLooseText} numeric keyboardType="decimal-pad" accessibilityLabel="Loose count" />
        </Field>
        {setPicked.error ? <Banner tone="red">{stickerError(setPicked.error)}</Banner> : null}
      </Sheet>

      <Sheet open={dialog === 'short'} onClose={() => setDialog(null)} title="Report short"
        footer={<><Button label="Cancel" flex onPress={() => setDialog(null)} /><Button label="Mark short" variant="danger" flex loading={short.isPending} disabled={reason.trim().length < 2} onPress={() => short.mutate()} /></>}>
        <T color={colors.text2} style={{ marginBottom: 12 }}>{shortItem?.description}</T>
        <Field label="Reason" required><Input value={reason} onChangeText={setReason} placeholder="e.g. Only 3 left in stock" accessibilityLabel="Reason" /></Field>
        <ErrorBanner error={short.error} />
      </Sheet>

      <Sheet open={dialog === 'cancel'} onClose={() => setDialog(null)} title={`Cancel ${o.number}`}
        footer={<><Button label="Keep order" flex onPress={() => setDialog(null)} /><Button label="Cancel order" variant="danger" flex loading={cancel.isPending} disabled={reason.trim().length < 3} onPress={() => cancel.mutate()} /></>}>
        <T color={colors.text2} style={{ marginBottom: 12 }}>The warehouse is told to stop packing it.</T>
        <Field label="Reason" required hint="At least 3 characters"><Input value={reason} onChangeText={setReason} accessibilityLabel="Reason" /></Field>
        <ErrorBanner error={cancel.error} />
      </Sheet>

      <Sheet open={dialog === 'bill'} onClose={() => setDialog(null)} title="Create bill from order"
        footer={<><Button label="Not now" flex onPress={() => setDialog(null)} /><Button label={postBill ? 'Create and post' : 'Create draft bill'} variant="primary" flex loading={bill.isPending} onPress={() => bill.mutate()} /></>}>
        <T color={colors.text2}>{`A bill for ${o.customerName} is made from the packed quantities at the customer's prices.`}</T>
        {can('invoice.post') && <Check checked={postBill} onChange={setPostBill} label="Post it now (deducts stock, adds to balance)" />}
        <ErrorBanner error={bill.error} />
      </Sheet>
    </Screen>
  );
}
