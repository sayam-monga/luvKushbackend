'use client';

import type { OrderItemView, OrderView } from '@wholesaleos/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Minus, Plus, Undo2 } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { OrderStatusBadge, UrgentTag } from '@/components/order-status';
import {
  Alert, Badge, Button, Card, CardHeader, cn, Dialog, ErrorAlert, ErrorState, Field, Input, LinkButton, Loading, Money, PageHeader, table, Textarea,
} from '@/components/ui';
import { ApiError, errorMessage } from '@/lib/api/client';
import { ordersApi, qrApi } from '@/lib/api/endpoints';
import { qrErrorText } from '@/lib/qr-errors';
import type { QrView } from '@wholesaleos/contracts';
import { useAuth } from '@/lib/auth';
import { markSelfAction } from '@/lib/realtime';
import { dateTime, qty } from '@/lib/format';

// Quick enough to watch a packer's progress, light enough for a page left open all day
const PACKING_POLL_MS = 10_000;

// Packing is judged on exact base-unit figures, so a line sold in cartons is done when every piece is in
const isFull = (i: OrderItemView) => Number(i.pickedBase) >= Number(i.baseQuantity);
const isDone = (i: OrderItemView) => isFull(i) || i.isShort;

function eventText(e: OrderView['events'][number]): string {
  const d = (e.data ?? {}) as Record<string, unknown>;
  switch (e.type) {
    case 'created': return 'Sent to warehouse';
    case 'picking_started': return 'Packing started';
    case 'taken_over': return 'Packing taken over';
    case 'shortage': return `Reported short: ${d.sku ?? ''} (${qty(String(d.packed ?? 0))} of ${qty(String(d.ordered ?? 0))})${d.reason ? `. ${d.reason}` : ''}`;
    case 'ready': return d.shortLines ? `Packed with ${d.shortLines} short line${d.shortLines === 1 ? '' : 's'}` : 'Packed and ready';
    case 'cancelled': return `Cancelled${d.reason ? `: ${d.reason}` : ''}`;
    case 'invoiced': return d.posted ? 'Bill created and posted' : 'Draft bill created';
    default: return e.type.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
  }
}

// ───────────── dialogs ─────────────

function ReasonDialog({
  open, onClose, title, label, presets, submitLabel, danger, minLength, onSubmit, pending, error, intro,
}: {
  open: boolean; onClose: () => void; title: string; label: string; presets?: string[]; submitLabel: string; danger?: boolean;
  minLength: number; onSubmit: (reason: string) => void; pending: boolean; error: unknown; intro?: React.ReactNode;
}) {
  const [reason, setReason] = useState('');
  useEffect(() => { if (open) setReason(''); }, [open]);
  const ok = reason.trim().length >= minLength;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button onClick={onClose}>Back</Button>
          <Button variant={danger ? 'danger' : 'primary'} loading={pending} disabled={!ok} onClick={() => onSubmit(reason.trim())}>{submitLabel}</Button>
        </>
      }
    >
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (ok) onSubmit(reason.trim()); }}>
        {intro}
        <ErrorAlert error={error} />
        {presets && (
          <div className="flex flex-wrap gap-2">
            {presets.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setReason(p)}
                className={cn('h-7 rounded-md border px-2.5 text-[12px]', reason === p ? 'border-zinc-900 text-zinc-900' : 'border-zinc-300 text-zinc-600 hover:border-zinc-400')}
              >
                {p}
              </button>
            ))}
          </div>
        )}
        <Field label={label} htmlFor="reason-text">
          <Textarea id="reason-text" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </form>
    </Dialog>
  );
}

// ───────────── picks ─────────────

/** What was taken for a line, box by box. Undo (when given) puts the quantity back on its box. */
function PicksList({ item, onUndo, busy }: { item: OrderItemView; onUndo?: (pickId: string) => void; busy?: boolean }) {
  if (!item.picks.length) return null;
  return (
    <ul className="mt-1 space-y-0.5" data-testid="picks">
      {item.picks.map((k) => (
        <li key={k.id} className="flex items-center gap-2 text-[12px] text-zinc-600" data-testid="pick">
          <span className={k.code ? 'font-mono' : ''}>{k.code ?? 'Loose, no sticker'}</span>
          <span className="tabular-nums text-zinc-900">{qty(k.quantity)} {item.baseUnit}</span>
          {onUndo && (
            <button type="button" disabled={busy} onClick={() => onUndo(k.id)} className="inline-flex items-center gap-0.5 rounded px-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-40" aria-label={`Undo ${k.code ?? 'loose'} ${qty(k.quantity)}`}>
              <Undo2 className="h-3 w-3" strokeWidth={1.75} aria-hidden />Undo
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

// ───────────── packing panel ─────────────

interface Pending { box: QrView; take: string }

function stickerProblem(kind: 'QR_NOT_BOUND' | 'QR_VOID' | 'QR_EMPTY', box: QrView): string {
  if (kind === 'QR_NOT_BOUND') return `${box.code} is a blank sticker. Receive or label the stock first.`;
  if (kind === 'QR_VOID') return `${box.code} was voided${box.replacedBy ? `. Use its replacement ${box.replacedBy}` : ''}.`;
  return `${box.code} is empty.`;
}

function PackingPanel({ order, onChange }: { order: OrderView; onChange: (o: OrderView) => void }) {
  const qc = useQueryClient();
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [shortItem, setShortItem] = useState<OrderItemView | null>(null);
  const scanRef = useRef<HTMLInputElement>(null);
  useEffect(() => { scanRef.current?.focus(); }, []);

  const apply = (o: OrderView) => { onChange(o); qc.invalidateQueries({ queryKey: ['orders'] }); };

  const [pending, setPending] = useState<Pending | null>(null);

  const scan = useMutation({
    mutationFn: ({ c, quantity }: { c: string; quantity?: string }) => ordersApi.scan(order.id, c, quantity),
    onSuccess: ({ order: o, matched, sticker }) => {
      apply(o);
      const hit = o.items.find((i) => i.id === matched.itemId);
      const line = hit ? `${hit.description}: ${qty(hit.pickedBase)} of ${qty(hit.baseQuantity)} ${hit.baseUnit}` : `Counted ${matched.description}`;
      setMsg({ ok: true, text: sticker ? `${sticker.code}: took ${qty(sticker.taken)}, ${qty(sticker.remainingInBox)} left in the box. ${line}` : line });
      setCode('');
      setPending(null);
      scanRef.current?.focus();
    },
    // Keep the confirm form open on a rejected quantity so the packer can correct it; a failed loose scan has no form to keep
    onError: (e) => { setMsg({ ok: false, text: qrErrorText(e) }); if (!pending) scanRef.current?.select(); },
  });

  // A sticker is looked up first so the packer can confirm how many to take from the box; any other code
  // (product barcode or SKU) goes straight to the scan call, which packs loose stock by count
  const lookup = useMutation({
    mutationFn: (c: string) => qrApi.get(c, order.id).then((box) => ({ box, c })).catch((e) => {
      if (e instanceof ApiError && e.status === 404 && e.code === 'UNKNOWN_QR') return { box: null, c };
      throw e;
    }),
    onSuccess: ({ box, c }) => {
      setMsg(null);
      if (!box) { scan.mutate({ c }); return; }
      const problem = box.status === 'BLANK' ? 'QR_NOT_BOUND' : box.status === 'VOID' ? 'QR_VOID' : box.status === 'EMPTY' ? 'QR_EMPTY' : null;
      if (problem) { setMsg({ ok: false, text: stickerProblem(problem, box) }); scanRef.current?.select(); return; }
      if (!box.forOrder) {
        const onOrder = order.items.some((i) => i.productId === box.productId);
        setMsg({ ok: false, text: onOrder ? `${box.productName} is already fully packed.` : `${box.productName} (${box.sku}) is not on this order. Check you have the right box.` });
        scanRef.current?.select();
        return;
      }
      setPending({ box, take: box.forOrder.suggested.replace(/\.0+$/, '') });
    },
    onError: (e) => { setMsg({ ok: false, text: qrErrorText(e) }); scanRef.current?.select(); },
  });
  const takeRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (pending) takeRef.current?.select(); }, [pending]);
  const undo = useMutation({
    mutationFn: (pickId: string) => ordersApi.undoPick(order.id, pickId),
    onSuccess: (o) => { apply(o); setMsg({ ok: true, text: 'Put back on the box.' }); },
    onError: (e) => setMsg({ ok: false, text: qrErrorText(e) }),
  });
  const setPicked = useMutation({
    mutationFn: ({ item, quantity }: { item: OrderItemView; quantity: number }) => ordersApi.setPicked(order.id, item.id, String(quantity)),
    onSuccess: apply,
    onError: (e) => setMsg({ ok: false, text: errorMessage(e) }),
  });
  const short = useMutation({
    mutationFn: ({ item, reason }: { item: OrderItemView; reason: string }) => ordersApi.short(order.id, item.id, reason),
    onSuccess: (o) => { apply(o); setShortItem(null); },
  });
  const ready = useMutation({
    mutationFn: () => { markSelfAction(order.id); return ordersApi.ready(order.id); },
    onSuccess: (o) => { apply(o); qc.invalidateQueries({ queryKey: ['dashboard'] }); },
  });

  const done = order.items.filter(isDone).length;
  const all = done === order.items.length;
  const busy = setPicked.isPending || undo.isPending || scan.isPending;

  return (
    <Card>
      <CardHeader
        title="Packing"
        actions={<span className="text-[12px] tabular-nums text-zinc-500">{done} of {order.items.length} lines done</span>}
      />
      <div className="flex flex-wrap items-center gap-3 border-b border-zinc-200 p-3">
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => { e.preventDefault(); if (code.trim() && !pending && !lookup.isPending) lookup.mutate(code.trim().toUpperCase()); }}
        >
          <div className="w-72">
            <Input
              ref={scanRef}
              value={code}
              onChange={(e) => { setCode(e.target.value); if (pending) setPending(null); }}
              placeholder="Scan or type a sticker code"
              aria-label="Sticker code"
              className="font-mono"
              autoComplete="off"
            />
          </div>
          <Button type="submit" loading={lookup.isPending} disabled={!!pending}>Find box</Button>
        </form>
        {msg && !pending && <span role="status" className={cn('text-[13px]', msg.ok ? 'text-emerald-700' : 'text-red-700')} data-testid="pack-msg">{msg.text}</span>}
      </div>
      {pending && (
        <form
          data-testid="take-confirm"
          className="flex flex-wrap items-center gap-3 border-b border-zinc-200 bg-zinc-50 px-3 py-2.5 text-[13px]"
          onSubmit={(e) => { e.preventDefault(); if (Number(pending.take) > 0) scan.mutate({ c: pending.box.code, quantity: pending.take }); }}
          onKeyDown={(e) => { if (e.key === 'Escape') { setPending(null); scanRef.current?.focus(); } }}
        >
          <span className="text-zinc-700">
            <span className="font-medium text-zinc-900">{pending.box.productName}</span>
            <span className="font-mono text-zinc-500"> {pending.box.code}</span>: take
          </span>
          <div className="w-24">
            <Input
              ref={takeRef}
              inputMode="decimal"
              aria-label="Quantity to take"
              className="h-8 tabular-nums"
              value={pending.take}
              onChange={(e) => setPending({ ...pending, take: e.target.value.replace(/[^\d.]/g, '') })}
            />
          </div>
          <span className="text-zinc-700">of <span className="tabular-nums font-medium text-zinc-900">{qty(pending.box.remainingQty)}</span> {pending.box.baseUnit} in this box</span>
          <span className="flex items-center gap-2">
            <Button type="submit" variant="primary" size="sm" loading={scan.isPending} disabled={!(Number(pending.take) > 0)}>Take</Button>
            <Button size="sm" onClick={() => { setPending(null); scanRef.current?.focus(); }}>Cancel</Button>
          </span>
          {msg && !msg.ok && <span role="status" className="w-full text-[13px] text-red-700">{msg.text}</span>}
        </form>
      )}
      <div className={table.wrap}>
        <table className={table.table}>
          <thead className={table.thead}>
            <tr>
              <th className={table.th}>Product</th>
              <th className={table.thNum}>Packed / needed</th>
              <th className={`${table.th} text-center`}>Pack loose (no sticker)</th>
              <th className={table.th}>State</th>
              <th className={table.th}><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {order.items.map((i) => {
              const picked = Number(i.pickedQuantity), need = Number(i.quantity);
              const full = isFull(i);
              const left = Number(i.baseQuantity) - Number(i.pickedBase);
              return (
                <tr key={i.id} className={`${table.tr} align-top`} data-testid="pack-line">
                  <td className={table.td}>
                    <div className="font-medium text-zinc-900">{i.description}</div>
                    <div className="font-mono text-[12px] text-zinc-500">{i.sku}</div>
                    <PicksList item={i} busy={busy} onUndo={(id) => undo.mutate(id)} />
                  </td>
                  <td className={table.tdNum}>
                    <div><span className="font-medium text-zinc-900">{qty(i.pickedBase)}</span> / {qty(i.baseQuantity)} {i.baseUnit}</div>
                    {i.unitCode !== i.baseUnit && <div className="text-[12px] text-zinc-500">ordered {qty(i.quantity)} {i.unitCode}</div>}
                  </td>
                  <td className={table.td}>
                    <div className="flex items-center justify-center gap-1">
                      <button
                        type="button"
                        aria-label={`One less ${i.description}, loose`}
                        disabled={busy || picked <= 0}
                        onClick={() => setPicked.mutate({ item: i, quantity: Math.max(0, Math.ceil(picked) - 1) })}
                        className="flex h-7 w-7 items-center justify-center rounded-md border border-zinc-300 text-zinc-600 hover:bg-zinc-50 disabled:opacity-40"
                      >
                        <Minus className="h-3.5 w-3.5" strokeWidth={2} />
                      </button>
                      <span className="w-14 text-center tabular-nums text-zinc-900" title={`In ${i.unitCode}`}>{qty(i.pickedQuantity)} {i.unitCode}</span>
                      <button
                        type="button"
                        aria-label={`One more ${i.description}, loose`}
                        disabled={busy || full}
                        onClick={() => setPicked.mutate({ item: i, quantity: Math.min(need, Math.floor(picked) + 1) })}
                        className="flex h-7 w-7 items-center justify-center rounded-md border border-zinc-300 text-zinc-600 hover:bg-zinc-50 disabled:opacity-40"
                      >
                        <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                      </button>
                    </div>
                  </td>
                  <td className={table.td}>
                    {full ? (
                      <span className="inline-flex items-center gap-1 text-[13px] text-emerald-700"><Check className="h-3.5 w-3.5" strokeWidth={2} />Packed</span>
                    ) : i.isShort ? (
                      <span className="text-[13px] text-amber-800" title={i.shortReason ?? undefined}>Short{i.shortReason ? `: ${i.shortReason}` : ''}</span>
                    ) : (
                      <span className="text-[13px] tabular-nums text-zinc-500">{qty(String(left))} {i.baseUnit} to go</span>
                    )}
                  </td>
                  <td className={`${table.td} text-right`}>
                    {!full && !i.isShort && <Button size="sm" variant="ghost" onClick={() => setShortItem(i)}>Can&apos;t find all</Button>}
                    {!full && <Button size="sm" variant="ghost" disabled={busy} onClick={() => setPicked.mutate({ item: i, quantity: need })}>Rest loose</Button>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-zinc-200 p-3">
        {ready.isError && <span className="mr-auto text-[13px] text-red-700">{errorMessage(ready.error)}</span>}
        {!all && !ready.isError && <span className="mr-auto text-[13px] text-zinc-500">Pack every line or mark it short to finish.</span>}
        <Button variant="primary" loading={ready.isPending} disabled={!all} onClick={() => ready.mutate()}>Order ready</Button>
      </div>
      <ReasonDialog
        open={!!shortItem}
        onClose={() => { setShortItem(null); short.reset(); }}
        title="Can't find all"
        label="What happened?"
        presets={['Not enough in stock', 'Damaged', 'Could not find it']}
        submitLabel="Mark short"
        minLength={2}
        pending={short.isPending}
        error={short.error}
        intro={shortItem && (
          <p className="text-[13px] text-zinc-600">
            {shortItem.description}: {qty(shortItem.pickedBase)} of {qty(shortItem.baseQuantity)} {shortItem.baseUnit} packed.
            The bill will only include what was packed.
          </p>
        )}
        onSubmit={(reason) => shortItem && short.mutate({ item: shortItem, reason })}
      />
    </Card>
  );
}

// ───────────── read-only items ─────────────

function ItemsTable({ order, prices }: { order: OrderView; prices: boolean }) {
  const showPacked = order.status !== 'PENDING' && order.status !== 'CANCELLED';
  const showDisc = order.items.some((i) => Number(i.discountPercent ?? 0) > 0);
  // What goes on the bill: packed quantity at the agreed price (server recomputes; this is a preview)
  const packedValue = order.items.reduce((s, i) => s + Number(i.pickedQuantity) * Number(i.unitPrice ?? 0) * (1 - Number(i.discountPercent ?? 0) / 100), 0);
  const anyShort = order.items.some((i) => !isFull(i));
  const showPackedValue = prices && (order.status === 'READY' || order.status === 'INVOICED') && anyShort;
  return (
    <Card>
      <CardHeader title="Items" actions={<span className="text-[12px] tabular-nums text-zinc-500">{order.items.length} line{order.items.length === 1 ? '' : 's'}</span>} />
      <div className={table.wrap}>
        <table className={table.table}>
          <thead className={table.thead}>
            <tr>
              <th className={`${table.th} w-10`}>#</th>
              <th className={table.th}>Product</th>
              <th className={table.thNum}>Ordered</th>
              {showPacked && <th className={table.thNum}>Packed</th>}
              {prices && <th className={table.thNum}>Rate</th>}
              {prices && showDisc && <th className={table.thNum}>Disc</th>}
              {prices && <th className={table.thNum}>Amount</th>}
            </tr>
          </thead>
          <tbody>
            {order.items.map((i) => {
              const shortNow = i.isShort && !isFull(i);
              return (
                <tr key={i.id} className={table.tr}>
                  <td className={`${table.td} tabular-nums text-zinc-400`}>{i.lineNo}</td>
                  <td className={table.td}>
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-zinc-900">{i.description}</span>
                      {shortNow && <Badge tone="amber">Short</Badge>}
                    </div>
                    <div className="text-[12px] text-zinc-500">
                      <span className="font-mono">{i.sku}</span>
                      {shortNow && i.shortReason && <span> · {i.shortReason}</span>}
                    </div>
                    {showPacked && <PicksList item={i} />}
                  </td>
                  <td className={table.tdNum}>{qty(i.quantity)} {i.unitCode}</td>
                  {showPacked && <td className={cn(table.tdNum, shortNow ? 'text-amber-800' : 'text-zinc-700')}>{qty(i.pickedBase)} / {qty(i.baseQuantity)} {i.baseUnit}</td>}
                  {prices && <td className={table.tdNum}><Money value={i.unitPrice} /></td>}
                  {prices && showDisc && <td className={`${table.tdNum} text-zinc-600`}>{Number(i.discountPercent ?? 0) ? `${Number(i.discountPercent)}%` : ''}</td>}
                  {prices && <td className={table.tdNum}><Money value={i.lineTotal} /></td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {prices && order.subtotal !== null && (
        <div className="space-y-1 border-t border-zinc-200 px-3 py-2.5 text-[13px]">
          <div className="flex justify-end">
            <span className="mr-8 text-zinc-600">{showPackedValue ? 'Ordered' : 'Subtotal'}</span>
            <Money value={order.subtotal} className={showPackedValue ? 'text-zinc-600' : 'font-semibold text-zinc-900'} />
          </div>
          {showPackedValue && (
            <div className="flex justify-end">
              <span className="mr-8 text-zinc-600">Packed, before tax</span>
              <Money value={String(packedValue)} className="font-semibold text-zinc-900" />
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

// ───────────── page ─────────────

export default function OrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const { can, session } = useAuth();
  const prices = can('pricing.read');
  const [cancelOpen, setCancelOpen] = useState(false);
  const [takeover, setTakeover] = useState<string | null>(null);

  const q = useQuery({
    queryKey: ['order', id],
    queryFn: () => ordersApi.get(id),
    // Scans by someone else emit no live event (API sends none for scan/picked/short), so poll
    // while another person is packing; every other change arrives over the socket
    refetchInterval: (qq) => {
      const d = qq.state.data;
      return d?.status === 'PICKING' && d.picker?.id !== session?.user.id ? PACKING_POLL_MS : false;
    },
  });
  const setOrder = (o: OrderView) => qc.setQueryData(['order', id], o);

  const start = useMutation({
    mutationFn: (take: boolean) => ordersApi.start(id, take),
    onSuccess: (o) => { setOrder(o); setTakeover(null); qc.invalidateQueries({ queryKey: ['orders'] }); },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'ORDER_BEING_PACKED') setTakeover(String(e.body.picker ?? 'Someone'));
    },
  });
  const cancel = useMutation({
    mutationFn: (reason: string) => ordersApi.cancel(id, reason),
    onSuccess: (o) => { setOrder(o); setCancelOpen(false); for (const k of ['orders', 'dashboard', 'stock']) qc.invalidateQueries({ queryKey: [k] }); },
  });
  const bill = useMutation({
    mutationFn: (post: boolean) => ordersApi.invoice(id, post),
    onSuccess: (inv) => {
      for (const k of ['orders', 'order', 'invoices', 'ledger', 'outstanding', 'dashboard', 'stock']) qc.invalidateQueries({ queryKey: [k] });
      router.push(`/invoices/${inv.id}`);
    },
  });

  if (q.isLoading) return <Loading />;
  if (q.isError) return <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card>;
  const o = q.data!;
  const mine = o.status === 'PICKING' && o.picker?.id === session?.user.id;
  const open = o.status === 'PENDING' || o.status === 'PICKING' || o.status === 'READY';
  const canPack = can('warehouse.pick') && (o.status === 'PENDING' || (o.status === 'PICKING' && !mine));

  const actions = (
    <>
      {open && can('order.cancel') && <Button variant="danger" onClick={() => setCancelOpen(true)}>Cancel order</Button>}
      {canPack && <Button variant={o.status === 'PENDING' ? 'primary' : 'secondary'} loading={start.isPending} onClick={() => start.mutate(false)}>Pack it myself</Button>}
      {o.status === 'READY' && can('invoice.create') && (
        <>
          <Button loading={bill.isPending && bill.variables === false} disabled={bill.isPending} onClick={() => bill.mutate(false)}>Create bill</Button>
          {can('invoice.post') && (
            <Button variant="primary" loading={bill.isPending && bill.variables === true} disabled={bill.isPending} onClick={() => bill.mutate(true)}>Create and post bill</Button>
          )}
        </>
      )}
      {o.status === 'INVOICED' && o.invoiceId && can('invoice.read') && <LinkButton href={`/invoices/${o.invoiceId}`} variant="primary">View bill</LinkButton>}
    </>
  );

  return (
    <div>
      <PageHeader
        back={{ href: '/orders', label: 'Orders' }}
        title={
          <span className="flex items-center gap-2.5">
            {o.number}
            <OrderStatusBadge status={o.status} picker={mine ? 'you' : o.picker?.name} />
            {o.isUrgent && open && <UrgentTag />}
          </span>
        }
        subtitle={<>
          {can('customer.read') ? <Link href={`/customers/${o.customerId}?tab=orders`} className="text-zinc-700 hover:text-zinc-900 hover:underline">{o.customerName}</Link> : o.customerName}
          {' · '}{dateTime(o.createdAt)}
        </>}
        actions={actions}
      />

      <div className="space-y-3">
        {start.isError && !(start.error instanceof ApiError && start.error.code === 'ORDER_BEING_PACKED') && <ErrorAlert error={start.error} />}
        {bill.isError && <ErrorAlert error={bill.error} />}
        {o.status === 'READY' && (
          <Alert>Packed{o.picker ? ` by ${o.picker.name}` : ''}. The bill uses the packed quantities and the prices agreed on this order.</Alert>
        )}
        {o.status === 'CANCELLED' && (
          <Alert title="Cancelled">{(o.cancelReason ?? 'No reason given').replace(/[.\s]*$/, '.')} Reserved stock has been released.</Alert>
        )}
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[1fr_320px]">
        <div className="min-w-0">
          {mine ? <PackingPanel order={o} onChange={setOrder} /> : <ItemsTable order={o} prices={prices} />}
        </div>
        <div className="space-y-4">
          <Card>
            <CardHeader title="Details" />
            <dl className="space-y-2.5 px-4 py-3 text-[13px]">
              <Row label="Customer">{o.customerName}</Row>
              <Row label="Created by">{o.createdBy?.name ?? 'Unknown'}</Row>
              {o.picker && <Row label={o.status === 'PICKING' ? 'Packing' : o.status === 'CANCELLED' ? 'Packer' : 'Packed by'}>{mine ? 'You' : o.picker.name}</Row>}
              <Row label="Progress"><span className="tabular-nums">{o.itemsPicked} of {o.itemsTotal} lines</span></Row>
              {o.notes && <Row label="Notes"><span className="whitespace-pre-line">{o.notes}</span></Row>}
            </dl>
          </Card>
          <Card>
            <CardHeader title="History" />
            <ol className="px-4 py-3">
              {o.events.map((e, n) => (
                <li key={n} className="relative flex gap-3 pb-3 last:pb-0">
                  <div className="flex flex-col items-center">
                    <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', n === o.events.length - 1 ? 'bg-zinc-900' : 'bg-zinc-300')} />
                    {n < o.events.length - 1 && <span className="mt-1 w-px flex-1 bg-zinc-200" />}
                  </div>
                  <div className="min-w-0 pb-0.5">
                    <div className="text-[13px] text-zinc-900">{eventText(e)}</div>
                    <div className="text-[12px] text-zinc-500">{dateTime(e.at)}{e.by ? ` · ${e.by}` : ''}</div>
                  </div>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>

      <ReasonDialog
        open={cancelOpen}
        onClose={() => { setCancelOpen(false); cancel.reset(); }}
        title={`Cancel ${o.number}?`}
        label="Reason"
        presets={['Customer cancelled', 'Entered by mistake', 'Duplicate order']}
        submitLabel="Cancel order"
        danger
        minLength={3}
        pending={cancel.isPending}
        error={cancel.error}
        intro={<p className="text-[13px] text-zinc-600">The warehouse is told to stop packing and the reserved stock is released.</p>}
        onSubmit={(r) => cancel.mutate(r)}
      />
      <Dialog
        open={!!takeover}
        onClose={() => setTakeover(null)}
        title="Take over packing?"
        footer={
          <>
            <Button onClick={() => setTakeover(null)}>Back</Button>
            <Button variant="primary" loading={start.isPending} onClick={() => start.mutate(true)}>Take over</Button>
          </>
        }
      >
        <p className="text-[13px] text-zinc-700">{takeover} is already packing this order. If you take over, they can no longer scan into it. What they packed so far is kept.</p>
      </Dialog>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[96px_1fr] gap-2">
      <dt className="text-zinc-500">{label}</dt>
      <dd className="min-w-0 text-zinc-900">{children}</dd>
    </div>
  );
}
