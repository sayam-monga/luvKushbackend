import type { OrderItemView, OrderView } from '@wholesaleos/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { OrderStatusBadge } from '../../components/order-status';
import { ScannerModal } from '../../components/scanner';
import { Banner, Button, Card, Check, ErrorBanner, ErrorState, Field, Input, Loading, Money, Row, Screen, SectionTitle, Sheet, T } from '../../components/ui';
import { ordersApi } from '../../lib/api/endpoints';
import { ApiError, errorMessage } from '../../lib/api/errors';
import { useAuth } from '../../lib/auth';
import { dateTime, money, num, qty } from '../../lib/format';
import { haptic } from '../../lib/haptics';
import { colors, hairline, TOUCH } from '../../lib/theme';

const stepper = { width: TOUCH, height: TOUCH, borderRadius: 8, borderWidth: hairline, borderColor: colors.borderStrong, alignItems: 'center' as const, justifyContent: 'center' as const, backgroundColor: colors.surface };
const EVENT_LABEL: Record<string, string> = {
  CREATED: 'Sent to warehouse', PICKING_STARTED: 'Packing started', READY: 'Ready', CANCELLED: 'Cancelled', INVOICED: 'Billed', SHORT: 'Reported short', TAKEN_OVER: 'Packing taken over',
};

function PackLine({ it, busy, onSet, onShort }: { it: OrderItemView; busy: boolean; onSet: (q: string) => void; onShort: () => void }) {
  const picked = num(it.pickedQuantity);
  const done = picked >= num(it.quantity);
  return (
    <View style={{ paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: hairline, borderBottomColor: colors.border }}>
      <View style={{ flexDirection: 'row' }}>
        <View style={{ flex: 1, paddingRight: 8 }}>
          <T weight="medium">{it.description}</T>
          <T v="caption" color={colors.muted}>{it.sku}</T>
        </View>
        <T weight="semibold" num color={it.isShort ? colors.danger : done ? colors.success : colors.text}>{`${qty(it.pickedQuantity)} / ${qty(it.quantity)} ${it.unitCode}`}</T>
      </View>
      {it.isShort ? <T v="small" color={colors.danger} style={{ marginTop: 4 }}>{`Short: ${it.shortReason ?? ''}`}</T> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 }}>
        <Pressable disabled={busy} onPress={() => onSet(String(Math.max(0, picked - 1)))} accessibilityRole="button" accessibilityLabel={`One less ${it.description}`} style={[stepper, busy && { opacity: 0.5 }]}><T weight="medium">-</T></Pressable>
        <Pressable disabled={busy} onPress={() => onSet(String(picked + 1))} accessibilityRole="button" accessibilityLabel={`One more ${it.description}`} style={[stepper, busy && { opacity: 0.5 }]}><T weight="medium">+</T></Pressable>
        <Button small label="All packed" disabled={busy || done} onPress={() => onSet(it.quantity)} />
        <Button small variant="danger" label="Short" disabled={busy} onPress={onShort} />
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

  const apply = (o: OrderView) => {
    qc.setQueryData(['orders', 'detail', id], o);
    for (const k of ['orders', 'dashboard']) void qc.invalidateQueries({ queryKey: [k], exact: false });
    void qc.invalidateQueries({ queryKey: ['orders', 'detail', id] });
  };
  const start = useMutation({ mutationFn: () => ordersApi.start(id, takeover), onSuccess: (o) => { haptic.success(); setTakeover(false); apply(o); },
    onError: (e) => { if (e instanceof ApiError && e.code === 'ORDER_BEING_PACKED') setTakeover(true); } });
  const setPicked = useMutation({ mutationFn: (v: { itemId: string; quantity: string }) => ordersApi.setPicked(id, v.itemId, v.quantity), onSuccess: apply });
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
  const allDone = o.items.every((i) => i.isShort || num(i.pickedQuantity) >= num(i.quantity));

  const footer = (() => {
    if (o.status === 'PENDING' && canPick) return <Button label="Pack it myself" variant="primary" loading={start.isPending} onPress={() => start.mutate()} />;
    if (packing) return (
      <View style={{ gap: 10 }}>
        <Button label="Scan packages" onPress={() => setScanning(true)} />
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
        {!takeover && <ErrorBanner error={start.error ?? setPicked.error ?? ready.error} />}
      </View>

      <SectionTitle right={<T v="small" num color={colors.muted}>{`${o.itemsPicked} of ${o.itemsTotal} packed`}</T>}>Items</SectionTitle>
      <Card>
        {o.items.map((it) => packing ? (
          <PackLine key={it.id} it={it} busy={setPicked.isPending} onSet={(quantity) => setPicked.mutate({ itemId: it.id, quantity })} onShort={() => { setShortItem(it); setReason(''); short.reset(); setDialog('short'); }} />
        ) : (
          <Row key={it.id} title={it.description}
            subtitle={`${it.sku}${it.isShort ? ` · Short: ${it.shortReason ?? ''}` : ''}`}
            right={<T weight="medium" num>{`${qty(it.pickedQuantity)} / ${qty(it.quantity)} ${it.unitCode}`}</T>}
            rightSub={it.lineTotal ? <Money value={it.lineTotal} v="caption" color={colors.muted} /> : undefined} />
        ))}
      </Card>
      {o.subtotal ? <T v="small" color={colors.muted} style={{ marginTop: 8 }}>{`Items total before tax and round-off: ${money(o.subtotal)} (estimate until billed)`}</T> : null}
      {packing && !allDone ? <T v="caption" color={colors.muted} style={{ marginTop: 8 }}>Scan each package, or use + and - to count. Mark an item Short if there is not enough stock.</T> : null}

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

      <ScannerModal open={scanning} onClose={() => setScanning(false)} continuous title={`Scan for ${o.number}`}
        onCode={async (code) => {
          try { const r = await ordersApi.scan(id, code); apply(r.order); haptic.success(); return { ok: true, message: `Counted ${r.matched.description}` }; }
          catch (e) { return { ok: false, message: e instanceof ApiError && e.code === 'UNKNOWN_CODE' ? 'This code does not match any product.' : errorMessage(e) }; }
        }} />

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
