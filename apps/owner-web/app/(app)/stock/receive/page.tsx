'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, X } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { ProductPicker } from '@/components/pickers';
import { Alert, Badge, Button, Card, CardHeader, cn, EmptyState, Field, Input, Loading, PageHeader, table } from '@/components/ui';
import { qrApi, productsApi } from '@/lib/api/endpoints';
import type { Product } from '@/lib/api/types';
import { useAuth } from '@/lib/auth';
import { qty } from '@/lib/format';
import { qrErrorText } from '@/lib/qr-errors';
import { useIdempotencyKey } from '@/lib/use-idempotency-key';

type Mode = 'RECEIVE' | 'TAG_EXISTING';
const MODES: { value: Mode; label: string; hint: string }[] = [
  { value: 'RECEIVE', label: 'New stock arrived', hint: 'Stock goes up by the box quantity' },
  { value: 'TAG_EXISTING', label: 'Label existing stock', hint: 'Boxes already counted; stock does not change' },
];

interface Bound { n: number; code: string; productId: string; productName: string; sku: string; unit: string; quantity: string; mode: Mode; at: string }

/** Use the configured receiving pack; legacy products fall back to their largest unit conversion. */
function usualBox(p: Product): string {
  const pack = p.units.find((u) => !u.isBase && u.isDefaultPack)
    ?? p.units.filter((u) => !u.isBase).reduce<Product['units'][number] | undefined>((best, u) => !best || Number(u.conversionFactor) > Number(best.conversionFactor) ? u : best, undefined);
  return pack?.conversionFactor ?? '1';
}

function Receive() {
  const params = useSearchParams();
  const qc = useQueryClient();
  const { can } = useAuth();
  const canTag = can('inventory.adjust');
  const idem = useIdempotencyKey();
  const [product, setProduct] = useState<Product | null>(null);
  // A deep link must not silently let a receive-only user book existing stock as new stock.
  const [mode, setMode] = useState<Mode>(params.get('mode') === 'TAG_EXISTING' ? 'TAG_EXISTING' : 'RECEIVE');
  const [quantity, setQuantity] = useState('');
  const [plannedBoxes, setPlannedBoxes] = useState('');
  const [scanningStarted, setScanningStarted] = useState(false);
  const [pendingCode, setPendingCode] = useState('');
  const [code, setCode] = useState('');
  const [rows, setRows] = useState<Bound[]>([]);
  const [error, setError] = useState<{ text: string; code: string } | null>(null);
  const scanRef = useRef<HTMLInputElement>(null);
  const seq = useRef(0);

  const preset = params.get('product');
  const presetQ = useQuery({ queryKey: ['product', preset], queryFn: () => productsApi.get(preset!), enabled: !!preset && !product });
  useEffect(() => { if (presetQ.data && !product) choose(presetQ.data); }, [presetQ.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = (p: Product | null) => {
    setProduct(p);
    setQuantity(p ? usualBox(p) : '');
    setPlannedBoxes('');
    setScanningStarted(!!p && mode === 'TAG_EXISTING');
    setPendingCode('');
    setCode('');
    setError(null);
  };

  const baseUnit = product?.units.find((u) => u.isBase)?.unitCode ?? '';
  const plannedCount = Number(plannedBoxes);
  const receivedCount = rows.filter((r) => r.productId === product?.id && r.mode === mode).length;
  const planComplete = mode === 'RECEIVE' && Number.isSafeInteger(plannedCount) && plannedCount > 0 && receivedCount >= plannedCount;
  const canScan = mode === 'TAG_EXISTING' || scanningStarted;
  // Keep the progress strip compact for large receipts; the numeric count stays exact.
  const progressDots = Math.min(plannedCount, 20);
  const filledDots = receivedCount > 0 && plannedCount > 0 ? Math.ceil((receivedCount / plannedCount) * progressDots) : 0;

  const lookup = useMutation({
    mutationFn: (c: string) => qrApi.get(c),
    onSuccess: (v) => {
      if (v.status !== 'BLANK') {
        setCode('');
        setError({ text: `${v.code} is not a blank sticker. Use a fresh sticker.`, code: v.status === 'VOID' ? 'QR_VOID' : 'QR_NOT_BLANK' });
        return;
      }
      setPendingCode(v.code);
      setCode('');
      setError(null);
    },
    onError: (e) => { setCode(''); setError({ text: qrErrorText(e, baseUnit), code: (e as { code?: string }).code ?? '' }); },
  });

  const bind = useMutation({
    mutationFn: ({ c, q, productId, mode: bindMode }: { c: string; q: string; productId: string; mode: Mode }) => qrApi.bind(c, { productId, quantity: q, mode: bindMode }, idem.get()),
    onSuccess: (v, variables) => {
      idem.settle();
      seq.current += 1;
      setRows((r) => [{ n: seq.current, code: v.code, productId: variables.productId, productName: v.productName ?? product?.name ?? '', sku: v.sku ?? product?.sku ?? '', unit: v.baseUnit ?? baseUnit, quantity: v.initialQty, mode: variables.mode, at: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) }, ...r]);
      setPendingCode('');
      setCode('');
      setQuantity(usualBox(product!));
      setError(null);
      for (const k of ['qr', 'stock', 'dashboard']) qc.invalidateQueries({ queryKey: [k] });
      scanRef.current?.focus();
    },
    onError: (e) => {
      idem.settle(e);
      setError({ text: qrErrorText(e, baseUnit), code: (e as { code?: string }).code ?? '' });
    },
  });

  const requestPending = lookup.isPending || bind.isPending;
  const workflowLocked = requestPending || !!pendingCode;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const c = code.trim().toUpperCase();
    if (!c || lookup.isPending || !canScan || planComplete) return;
    if (!product) return setError({ text: 'Choose the product first.', code: '' });
    if (mode === 'TAG_EXISTING' && !canTag) return setError({ text: 'Labeling stock already counted needs manager permission. Select New stock arrived only if this is new stock.', code: 'PERMISSION_DENIED' });
    lookup.mutate(c);
  };

  const sum = (m: Mode) => rows.filter((r) => r.mode === m).reduce((n, r) => n + Number(r.quantity), 0);
  const cnt = (m: Mode) => rows.filter((r) => r.mode === m).length;
  return (
    <div>
      <PageHeader
        title="Receive or label stock"
        subtitle="Scan a blank sticker for each box. The box quantity is recorded on the sticker."
        back={{ href: '/stock/stickers', label: 'Box stickers' }}
      />
      <div className="grid gap-4 xl:grid-cols-[360px_minmax(0,1fr)]">
        <Card className="h-fit">
          <CardHeader title="This box" />
          <div className="space-y-4 p-4">
            <fieldset>
              <legend className="mb-1.5 text-[13px] font-medium text-zinc-700">What are you doing?</legend>
              <div className="space-y-2">
                {MODES.filter((m) => m.value !== 'TAG_EXISTING' || canTag).map((m) => (
                  <label key={m.value} className={cn('flex cursor-pointer items-start gap-2 rounded-md border px-3 py-2', mode === m.value ? 'border-zinc-900' : 'border-zinc-200 hover:border-zinc-300')}>
                    <input type="radio" name="mode" disabled={workflowLocked} className="mt-0.5 accent-brand-600" checked={mode === m.value} onChange={() => { setMode(m.value); setScanningStarted(m.value === 'TAG_EXISTING'); setPlannedBoxes(''); setPendingCode(''); setError(null); }} />
                    <span>
                      <span className="block text-[13px] font-medium text-zinc-900">{m.label}</span>
                      <span className="block text-[12px] text-zinc-500">{m.hint}</span>
                    </span>
                  </label>
                ))}
              </div>
              {!canTag && <p className="mt-1.5 text-[12px] text-amber-800">Labeling stock already counted needs manager permission. Select New stock arrived only if these goods should increase inventory.</p>}
            </fieldset>

            <Field label="Product">
              {product ? (
                <div className="flex items-center justify-between gap-2 rounded-md border border-zinc-200 px-3 py-2 text-[13px]">
                  <div className="min-w-0">
                    <div className="truncate font-medium text-zinc-900">{product.name}</div>
                    <div className="font-mono text-[12px] text-zinc-500">{product.sku}</div>
                  </div>
                  <button type="button" disabled={workflowLocked} onClick={() => choose(null)} className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 disabled:opacity-40" aria-label="Choose another product">
                    <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                </div>
              ) : <ProductPicker value={null} onSelect={choose} autoFocus />}
            </Field>

            {product && mode === 'RECEIVE' && !scanningStarted ? (
              <>
                <Field label="How many boxes arrived?" htmlFor="planned-boxes" hint="You can change this count later if needed.">
                  <Input id="planned-boxes" value={plannedBoxes} onChange={(e) => setPlannedBoxes(e.target.value.replace(/[^\d]/g, ''))} inputMode="numeric" className="tabular-nums" />
                </Field>
                <Button type="button" variant="primary" disabled={!Number.isSafeInteger(plannedCount) || plannedCount < 1 || workflowLocked} onClick={() => setScanningStarted(true)}>Start scanning</Button>
              </>
            ) : null}

            {product && canScan ? (
              <>
                {mode === 'RECEIVE' ? <div aria-live="polite" className="space-y-2 rounded-md border border-zinc-200 bg-zinc-50 p-3">
                  <div className="flex items-center justify-between text-[13px]">
                    <span className="font-medium text-zinc-900">{planComplete ? 'All planned boxes scanned' : 'Scan one sticker per box'}</span>
                    <span className="tabular-nums text-zinc-600">{Math.min(receivedCount, plannedCount)} / {plannedCount}</span>
                  </div>
                  <div role="progressbar" aria-label="Boxes scanned" aria-valuemin={0} aria-valuemax={plannedCount} aria-valuenow={Math.min(receivedCount, plannedCount)} className="flex flex-wrap gap-1.5">
                    {Array.from({ length: progressDots }, (_, i) => <span key={i} className={`h-2.5 w-2.5 rounded-full ${i < filledDots ? 'bg-brand-600' : 'bg-zinc-300'}`} />)}
                  </div>
                </div> : null}
                {!pendingCode && !planComplete ? (
                  <form onSubmit={submit}>
                    <Field label="Scan a blank sticker" htmlFor="sticker-code" hint="Scan with the handheld scanner, or type the code and press Enter.">
                      <div className="flex gap-2">
                        <Input
                          id="sticker-code"
                          ref={scanRef}
                          value={code}
                          onChange={(e) => setCode(e.target.value)}
                          placeholder="WQ-000123-K7M3QX"
                          className="font-mono"
                          autoComplete="off"
                          autoFocus
                          disabled={requestPending}
                        />
                        <Button type="submit" variant="primary" loading={lookup.isPending} disabled={!code.trim() || (mode === 'TAG_EXISTING' && !canTag)}>Check sticker</Button>
                      </div>
                    </Field>
                  </form>
                ) : null}
                {pendingCode ? (
                  <div className="space-y-3 rounded-md border border-brand-200 bg-brand-50 p-3">
                    <p className="font-mono text-sm font-semibold text-zinc-900">{pendingCode} is blank and ready</p>
                    <Field label={`How many ${baseUnit} are in this box?`} htmlFor="box-qty" hint="Prefilled with the usual box. Adjust for a short or partial box.">
                      <Input id="box-qty" inputMode="decimal" className="tabular-nums" value={quantity} onChange={(e) => setQuantity(e.target.value.replace(/[^\d.]/g, ''))} />
                    </Field>
                    <div className="flex gap-2">
                      <Button type="button" disabled={requestPending} onClick={() => { setPendingCode(''); setCode(''); setError(null); scanRef.current?.focus(); }}>Cancel</Button>
                      <Button type="button" variant="primary" loading={bind.isPending} disabled={!Number(quantity) || Number(quantity) <= 0 || !product || requestPending || (mode === 'TAG_EXISTING' && !canTag)} onClick={() => product && bind.mutate({ c: pendingCode, q: quantity.trim(), productId: product.id, mode })}>Confirm box</Button>
                    </div>
                  </div>
                ) : null}
                {mode === 'RECEIVE' ? <Button type="button" variant="ghost" disabled={requestPending} onClick={() => { setScanningStarted(false); setPendingCode(''); setCode(''); }}>Change planned count</Button> : null}
              </>
            ) : null}
            {error && (
              <Alert tone="error">
                <div data-testid="bind-error" data-code={error.code}>{error.text}</div>
              </Alert>
            )}
          </div>
        </Card>

        <Card className="h-fit">
          <CardHeader title="Boxes this session" actions={<span className="text-[12px] tabular-nums text-zinc-500">{rows.length} box{rows.length === 1 ? '' : 'es'}</span>} />
          {!rows.length ? (
            <EmptyState title="Boxes you scan appear here." />
          ) : (
            <>
              <div className="flex flex-wrap gap-x-8 gap-y-1 border-b border-zinc-200 px-4 py-3 text-[13px]" data-testid="session-totals">
                {cnt('RECEIVE') > 0 && <div><span className="text-zinc-500">Received </span><span className="font-medium tabular-nums text-zinc-900">{cnt('RECEIVE')} boxes, {qty(String(sum('RECEIVE')))} units</span></div>}
                {cnt('TAG_EXISTING') > 0 && <div><span className="text-zinc-500">Labelled </span><span className="font-medium tabular-nums text-zinc-900">{cnt('TAG_EXISTING')} boxes, {qty(String(sum('TAG_EXISTING')))} units</span></div>}
              </div>
              <div className={table.wrap}>
                <table className={table.table}>
                  <thead className={table.thead}>
                    <tr>
                      <th className={table.th}>Sticker</th>
                      <th className={table.th}>Product</th>
                      <th className={table.thNum}>Quantity</th>
                      <th className={table.th}>Type</th>
                      <th className={table.th}>Time</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.n} className={table.tr} data-testid="bound-row">
                        <td className={`${table.td} font-mono font-medium text-zinc-900`}><span className="inline-flex items-center gap-1.5"><Check className="h-3.5 w-3.5 text-emerald-700" strokeWidth={2} aria-hidden />{r.code}</span></td>
                        <td className={table.td}>{r.productName}<div className="font-mono text-[12px] text-zinc-500">{r.sku}</div></td>
                        <td className={table.tdNum}>{qty(r.quantity)} {r.unit}</td>
                        <td className={table.td}><Badge tone={r.mode === 'RECEIVE' ? 'green' : 'gray'}>{r.mode === 'RECEIVE' ? 'Received' : 'Labelled'}</Badge></td>
                        <td className={`${table.td} tabular-nums text-zinc-500`}>{r.at}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}

export default function ReceivePage() {
  return (
    <Suspense fallback={<Loading />}>
      <Receive />
    </Suspense>
  );
}
