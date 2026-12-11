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

interface Bound { n: number; code: string; productName: string; sku: string; unit: string; quantity: string; mode: Mode; at: string }

/** The usual box: the product's largest unit conversion (e.g. 1 carton = 50 pieces), else 1. */
function usualBox(p: Product): string {
  const m = p.units.reduce((best, u) => Math.max(best, Number(u.conversionFactor) || 1), 1);
  return String(m);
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
    setError(null);
    if (p) setTimeout(() => scanRef.current?.focus(), 0);
  };

  const baseUnit = product?.units.find((u) => u.isBase)?.unitCode ?? '';
  const qtyOk = Number(quantity) > 0;

  const bind = useMutation({
    mutationFn: (c: string) => qrApi.bind(c, { productId: product!.id, quantity: quantity.trim(), mode }, idem.get()),
    onSuccess: (v) => {
      idem.settle();
      seq.current += 1;
      setRows((r) => [{ n: seq.current, code: v.code, productName: v.productName ?? product!.name, sku: v.sku ?? product!.sku, unit: v.baseUnit ?? baseUnit, quantity: v.initialQty, mode, at: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) }, ...r]);
      setCode('');
      setError(null);
      for (const k of ['qr', 'stock', 'dashboard']) qc.invalidateQueries({ queryKey: [k] });
      scanRef.current?.focus();
    },
    onError: (e) => {
      idem.settle(e);
      setError({ text: qrErrorText(e, baseUnit), code: (e as { code?: string }).code ?? '' });
      scanRef.current?.select();
    },
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const c = code.trim().toUpperCase();
    if (!c || bind.isPending) return;
    if (!product) return setError({ text: 'Choose the product first.', code: '' });
    if (mode === 'TAG_EXISTING' && !canTag) return setError({ text: 'Labeling stock already counted needs manager permission. Select New stock arrived only if this is new stock.', code: 'PERMISSION_DENIED' });
    if (!qtyOk) return setError({ text: 'Enter how many are in the box.', code: '' });
    bind.mutate(c);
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
                    <input type="radio" name="mode" className="mt-0.5 accent-brand-600" checked={mode === m.value} onChange={() => { setMode(m.value); setError(null); }} />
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
                  <button type="button" onClick={() => choose(null)} className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700" aria-label="Choose another product">
                    <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                </div>
              ) : <ProductPicker value={null} onSelect={choose} autoFocus />}
            </Field>

            <Field label={`Quantity in this box${baseUnit ? ` (${baseUnit})` : ''}`} htmlFor="box-qty" hint="Prefilled with the usual box. Change it for a part box.">
              <Input id="box-qty" inputMode="decimal" className="tabular-nums" value={quantity} onChange={(e) => setQuantity(e.target.value.replace(/[^\d.]/g, ''))} disabled={!product} />
            </Field>

            <form onSubmit={submit}>
              <Field label="Scan the sticker" htmlFor="sticker-code" hint="Scan with the handheld scanner, or type the code and press Enter.">
                <div className="flex gap-2">
                  <Input
                    id="sticker-code"
                    ref={scanRef}
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="WQ-000123"
                    className="font-mono"
                    autoComplete="off"
                    disabled={!product}
                  />
                  <Button type="submit" variant="primary" loading={bind.isPending} disabled={!product || !code.trim() || (mode === 'TAG_EXISTING' && !canTag)}>Add box</Button>
                </div>
              </Field>
            </form>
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
