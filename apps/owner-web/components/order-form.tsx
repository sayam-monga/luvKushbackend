'use client';

import { createOrderRequest, type CreateOrderRequest } from '@wholesaleos/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useFieldArray, useForm, useWatch, type Control, type UseFormSetValue } from 'react-hook-form';
import { ApiError, errorMessage } from '@/lib/api/client';
import { customersApi, ordersApi, pricingApi, productsApi } from '@/lib/api/endpoints';
import type { Customer, Product } from '@/lib/api/types';
import { useAuth } from '@/lib/auth';
import { money, qty as fmtQty } from '@/lib/format';
import { useIdempotencyKey } from '@/lib/use-idempotency-key';
import { CustomerPicker, ProductPicker } from './pickers';
import { Alert, Button, Card, CardHeader, cn, Field, Input, Money, Select, Textarea } from './ui';

interface Line {
  product: Product | null;
  unitId: string;
  quantity: string;
  unitPrice: string;
  discountPercent: string;
  resolvedPrice: string | null;
  resolvedDiscount: string | null;
  priceEdited: boolean;
}

interface FormValues {
  customer: Customer | null;
  notes: string;
  isUrgent: boolean;
  lines: Line[];
}

interface Shortage { productId: string; available: string; requested: string }

const emptyLine = (): Line => ({
  product: null, unitId: '', quantity: '1', unitPrice: '', discountPercent: '0', resolvedPrice: null, resolvedDiscount: null, priceEdited: false,
});
const DECIMAL = /^\d+(\.\d{1,4})?$/;
const sameNumber = (a: string | null, b: string | null) => a !== null && b !== null && Number(a) === Number(b);
const lineAmount = (l: Line) => (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0) * (1 - (Number(l.discountPercent) || 0) / 100);

function shortageText(s: Shortage, product: Product | null) {
  const base = product?.units.find((u) => u.isBase)?.unitCode ?? '';
  const avail = Number(s.available);
  return avail <= 0 ? 'Out of stock' : `Only ${fmtQty(s.available)}${base ? ` ${base}` : ''} available`;
}

function OrderLine({
  index, control, setValue, customerId, prices, onRemove, onEnter, productRef, error,
}: {
  index: number; control: Control<FormValues>; setValue: UseFormSetValue<FormValues>; customerId?: string; prices: boolean;
  onRemove: () => void; onEnter: () => void; productRef: (el: HTMLInputElement | null) => void; error?: string;
}) {
  const line = useWatch({ control, name: `lines.${index}` });
  const qtyRef = useRef<HTMLInputElement>(null);
  const product = line.product;
  const priceQ = useQuery({
    queryKey: ['price', customerId, product?.id, line.unitId],
    queryFn: () => pricingApi.resolve({ customerId: customerId!, productId: product!.id, unitId: line.unitId }),
    enabled: prices && !!customerId && !!product && !!line.unitId,
    staleTime: 60_000,
  });
  useEffect(() => {
    const r = priceQ.data;
    if (!r) return;
    setValue(`lines.${index}.resolvedPrice`, r.unitPrice);
    setValue(`lines.${index}.resolvedDiscount`, r.discount);
    if (!line.priceEdited) {
      setValue(`lines.${index}.unitPrice`, String(Number(r.unitPrice)));
      setValue(`lines.${index}.discountPercent`, String(Number(r.discount)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [priceQ.data]);

  const onKey = (e: React.KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); onEnter(); } };
  const edited = !!product && line.priceEdited && line.resolvedPrice !== null;
  const rateChanged = edited && !sameNumber(line.unitPrice, line.resolvedPrice);
  const discChanged = edited && !sameNumber(line.discountPercent || '0', line.resolvedDiscount);

  return (
    <tr className="border-b border-zinc-100 align-top">
      <td className="px-2 pt-3.5 text-xs tabular-nums text-zinc-400">{index + 1}</td>
      <td className="min-w-[16rem] px-2 py-1.5">
        <ProductPicker
          value={product}
          inputRef={productRef}
          invalid={!!error}
          onSelect={(p) => {
            const base = p.units.find((u) => u.isBase) ?? p.units[0];
            setValue(`lines.${index}.product`, p, { shouldDirty: true });
            setValue(`lines.${index}.unitId`, base?.unitId ?? p.baseUnitId);
            setValue(`lines.${index}.unitPrice`, base ? String(Number(base.sellingPrice)) : '');
            setValue(`lines.${index}.priceEdited`, false);
            setTimeout(() => qtyRef.current?.select(), 0);
          }}
        />
        {product && !error && <div className="mt-0.5 font-mono text-[11px] text-zinc-500">{product.sku}</div>}
        {error && <div className="mt-0.5 text-[11px] text-red-700">{error}</div>}
      </td>
      <td className="w-24 px-2 py-1.5">
        <Input
          ref={qtyRef}
          inputMode="decimal"
          aria-label={`Quantity line ${index + 1}`}
          aria-invalid={!!error || (!!line.quantity && !DECIMAL.test(line.quantity))}
          className="text-right tabular-nums"
          value={line.quantity}
          onChange={(e) => setValue(`lines.${index}.quantity`, e.target.value, { shouldDirty: true })}
          onKeyDown={onKey}
        />
      </td>
      <td className="w-28 px-2 py-1.5">
        <Select
          aria-label={`Unit line ${index + 1}`}
          value={line.unitId}
          disabled={!product}
          onChange={(e) => {
            const u = product?.units.find((x) => x.unitId === e.target.value);
            setValue(`lines.${index}.unitId`, e.target.value, { shouldDirty: true });
            setValue(`lines.${index}.priceEdited`, false);
            if (u) setValue(`lines.${index}.unitPrice`, String(Number(u.sellingPrice)));
          }}
        >
          {!product && <option value="">Unit</option>}
          {product?.units.map((u) => (
            <option key={u.unitId} value={u.unitId}>{u.unitCode}{!u.isBase ? ` (${Number(u.conversionFactor)})` : ''}</option>
          ))}
        </Select>
      </td>
      {prices && (
        <>
          <td className="w-32 px-2 py-1.5">
            <Input
              inputMode="decimal"
              aria-label={`Rate line ${index + 1}`}
              className={cn('text-right tabular-nums', rateChanged && 'border-amber-400 bg-amber-50')}
              value={line.unitPrice}
              disabled={!product}
              onChange={(e) => { setValue(`lines.${index}.unitPrice`, e.target.value, { shouldDirty: true }); setValue(`lines.${index}.priceEdited`, true); }}
              onKeyDown={onKey}
            />
            {rateChanged && <div className="mt-0.5 whitespace-nowrap text-[11px] text-amber-700">List {money(line.resolvedPrice)}</div>}
          </td>
          <td className="w-20 px-2 py-1.5">
            <Input
              inputMode="decimal"
              aria-label={`Discount percent line ${index + 1}`}
              className={cn('text-right tabular-nums', discChanged && 'border-amber-400 bg-amber-50')}
              value={line.discountPercent}
              disabled={!product}
              onChange={(e) => { setValue(`lines.${index}.discountPercent`, e.target.value, { shouldDirty: true }); setValue(`lines.${index}.priceEdited`, true); }}
              onKeyDown={onKey}
            />
          </td>
          <td className="num w-32 px-2 pt-3.5 text-zinc-700">{product ? <Money value={String(lineAmount(line))} /> : ''}</td>
        </>
      )}
      <td className="w-8 px-1 pt-2.5">
        <button type="button" onClick={onRemove} className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700" aria-label={`Remove line ${index + 1}`} tabIndex={-1}>
          <X className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
      </td>
    </tr>
  );
}

export function OrderForm({ initialCustomerId }: { initialCustomerId?: string | null }) {
  const router = useRouter();
  const qc = useQueryClient();
  const { can } = useAuth();
  const prices = can('pricing.read');
  const idem = useIdempotencyKey();
  const productRefs = useRef<(HTMLInputElement | null)[]>([]);
  const [localError, setLocalError] = useState<string | null>(null);
  const [lineErrors, setLineErrors] = useState<Record<number, string>>({});
  const [scan, setScan] = useState('');
  const [scanMsg, setScanMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const { control, setValue, getValues, handleSubmit, register, watch } = useForm<FormValues>({
    defaultValues: { customer: null, notes: '', isUrgent: false, lines: [emptyLine()] },
  });
  const { fields, append, remove } = useFieldArray({ control, name: 'lines' });
  const customer = watch('customer');
  const lines = useWatch({ control, name: 'lines' });

  const prefill = useQuery({ queryKey: ['customer', initialCustomerId], queryFn: () => customersApi.get(initialCustomerId!), enabled: !!initialCustomerId });
  useEffect(() => {
    if (prefill.data && !getValues('customer')) setValue('customer', prefill.data);
  }, [prefill.data, getValues, setValue]);

  const subtotal = useMemo(() => lines.reduce((s, l) => s + (l.product ? lineAmount(l) : 0), 0), [lines]);
  const count = lines.filter((l) => l.product).length;

  const addLineAndFocus = () => {
    const ls = getValues('lines');
    const emptyIdx = ls.findIndex((l) => !l.product);
    if (emptyIdx >= 0) { productRefs.current[emptyIdx]?.focus(); return; }
    append(emptyLine(), { shouldFocus: false });
    setTimeout(() => productRefs.current[ls.length]?.focus(), 0);
  };

  const onScan = async (code: string) => {
    if (!code.trim()) return;
    setScanMsg(null);
    try {
      const p = await productsApi.byCode(code.trim());
      const base = p.units.find((u) => u.isBase) ?? p.units[0];
      const ls = getValues('lines');
      const existing = ls.findIndex((l) => l.product?.id === p.id && l.unitId === base?.unitId);
      if (existing >= 0) {
        setValue(`lines.${existing}.quantity`, String((Number(ls[existing].quantity) || 0) + 1), { shouldDirty: true });
      } else {
        const line: Line = { ...emptyLine(), product: p, unitId: base?.unitId ?? p.baseUnitId, unitPrice: base ? String(Number(base.sellingPrice)) : '' };
        const emptyIdx = ls.findIndex((l) => !l.product);
        if (emptyIdx >= 0) setValue(`lines.${emptyIdx}`, line, { shouldDirty: true });
        else append(line, { shouldFocus: false });
      }
      setScanMsg({ ok: true, text: `Added ${p.name}` });
      setScan('');
    } catch (e) {
      setScanMsg({ ok: false, text: e instanceof ApiError && e.status === 404 ? `No product with code "${code}"` : errorMessage(e) });
    }
  };

  const send = useMutation({
    mutationFn: (body: CreateOrderRequest) => ordersApi.create(body, idem.get()),
    onSuccess: (o) => {
      idem.settle();
      qc.setQueryData(['order', o.id], o);
      qc.invalidateQueries({ queryKey: ['orders'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      router.push(`/orders/${o.id}`);
    },
    onError: (e) => {
      idem.settle(e);
      // Put each stock shortage next to the line it belongs to
      if (e instanceof ApiError && e.code === 'INSUFFICIENT_STOCK' && Array.isArray(e.body.shortages)) {
        const ls = getValues('lines');
        const errs: Record<number, string> = {};
        for (const s of e.body.shortages as Shortage[]) {
          ls.forEach((l, i) => { if (l.product?.id === s.productId) errs[i] = shortageText(s, l.product); });
        }
        setLineErrors(errs);
      }
    },
  });

  const submit = handleSubmit((v) => {
    setLocalError(null);
    send.reset();
    const errs: Record<number, string> = {};
    const items: CreateOrderRequest['items'] = [];
    v.lines.forEach((l, i) => {
      if (!l.product) return;
      if (!DECIMAL.test(l.quantity) || Number(l.quantity) <= 0) errs[i] = 'Enter a quantity above 0';
      else if (prices && (l.unitPrice === '' || !DECIMAL.test(l.unitPrice))) errs[i] = 'Enter a valid rate';
      else if (prices && (!DECIMAL.test(l.discountPercent || '0') || Number(l.discountPercent) > 100)) errs[i] = 'Discount must be 0 to 100';
      const priceChanged = l.resolvedPrice === null || !sameNumber(l.unitPrice, l.resolvedPrice);
      const discChanged = l.resolvedDiscount === null || !sameNumber(l.discountPercent || '0', l.resolvedDiscount);
      items.push({
        productId: l.product.id,
        unitId: l.unitId,
        quantity: l.quantity,
        // Only send prices the user changed, so an untouched line never needs pricing.override
        ...(prices && l.priceEdited && priceChanged ? { unitPrice: l.unitPrice } : {}),
        ...(prices && l.priceEdited && discChanged ? { discountPercent: l.discountPercent || '0' } : {}),
      });
    });
    setLineErrors(errs);
    if (!v.customer) { setLocalError('Choose a customer.'); return; }
    if (!items.length) { setLocalError('Add at least one item.'); return; }
    if (Object.keys(errs).length) { setLocalError('Fix the highlighted lines.'); return; }
    const check = createOrderRequest.safeParse({ customerId: v.customer.id, items, notes: v.notes.trim() || undefined, isUrgent: v.isUrgent });
    if (!check.success) { setLocalError(check.error.issues.map((i) => i.message).join('. ')); return; }
    send.mutate(check.data);
  });

  const stockError = send.error instanceof ApiError && send.error.code === 'INSUFFICIENT_STOCK';

  return (
    <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="max-w-[1200px] space-y-4">
      <Card>
        <div className="grid gap-3 p-4 md:grid-cols-[2fr_1fr]">
          <Field label="Customer" required htmlFor="ord-customer">
            <CustomerPicker
              id="ord-customer"
              value={customer}
              autoFocus={!initialCustomerId}
              invalid={localError === 'Choose a customer.'}
              onSelect={(c) => { setValue('customer', c); setTimeout(() => productRefs.current[0]?.focus(), 0); }}
            />
          </Field>
          <div className="flex items-end pb-2">
            <label className="flex items-center gap-2 text-[13px] text-zinc-800">
              <input type="checkbox" className="h-4 w-4 accent-brand-600" {...register('isUrgent')} />
              Urgent
              <span className="text-zinc-500">(goes to the top of the warehouse list)</span>
            </label>
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Items"
          actions={
            <div className="flex items-center gap-2">
              {scanMsg && <span className={cn('text-xs', scanMsg.ok ? 'text-emerald-700' : 'text-red-700')}>{scanMsg.text}</span>}
              <Input
                placeholder="Scan barcode / QR"
                aria-label="Scan barcode"
                value={scan}
                onChange={(e) => setScan(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onScan(scan); } }}
                className="h-8 w-48 text-xs"
              />
            </div>
          }
        />
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="border-b border-zinc-200 text-left text-[12px] font-medium text-zinc-500">
              <tr>
                <th className="w-8 px-2 py-2">#</th>
                <th className="px-2 py-2">Product</th>
                <th className="px-2 py-2 text-right">Qty</th>
                <th className="px-2 py-2">Unit</th>
                {prices && <th className="px-2 py-2 text-right">Rate (₹)</th>}
                {prices && <th className="px-2 py-2 text-right">Disc %</th>}
                {prices && <th className="px-2 py-2 text-right">Amount</th>}
                <th className="w-8" />
              </tr>
            </thead>
            <tbody>
              {fields.map((f, i) => (
                <OrderLine
                  key={f.id}
                  index={i}
                  control={control}
                  setValue={setValue}
                  customerId={customer?.id}
                  prices={prices}
                  error={lineErrors[i]}
                  productRef={(el) => { productRefs.current[i] = el; }}
                  onEnter={addLineAndFocus}
                  onRemove={() => { if (fields.length === 1) setValue('lines.0', emptyLine()); else remove(i); setLineErrors({}); }}
                />
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-start justify-between gap-4 border-t border-zinc-200 p-3">
          <div className="space-y-1">
            <Button size="sm" onClick={addLineAndFocus}>+ Add item</Button>
            <p className="text-[11px] text-zinc-500">Enter on qty, rate or discount adds a row.</p>
          </div>
          {prices && (
            <div className="min-w-[16rem] text-sm">
              <div className="flex justify-between gap-6 font-semibold"><span>Subtotal</span><Money value={String(subtotal)} /></div>
              <p className="mt-1 text-right text-[11px] text-zinc-500">Estimate. The bill is made from what is actually packed.</p>
            </div>
          )}
        </div>
      </Card>

      <Card className="p-4">
        <Field label="Notes for the warehouse" htmlFor="ord-notes">
          <Textarea id="ord-notes" rows={2} placeholder="Optional, e.g. pack cartons separately" {...register('notes')} />
        </Field>
      </Card>

      {(localError || send.isError) && (
        <div className="space-y-2">
          {localError && <Alert tone="error">{localError}</Alert>}
          {send.isError && (stockError
            ? <Alert tone="error" title="Not enough stock">Reduce the quantities marked above, then send again.</Alert>
            : <Alert tone="error">{errorMessage(send.error)}</Alert>)}
        </div>
      )}

      <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center justify-end gap-2 border-t border-zinc-200 bg-white px-4 py-3 lg:-mx-8 lg:px-8">
        <span className="mr-auto text-sm text-zinc-600">
          {count} item{count === 1 ? '' : 's'}
          {prices && <> · Subtotal <Money value={String(subtotal)} className="font-semibold text-zinc-900" /></>}
        </span>
        <Button onClick={() => router.back()} disabled={send.isPending}>Cancel</Button>
        <Button type="submit" variant="primary" loading={send.isPending}>Send to warehouse</Button>
      </div>
    </form>
  );
}
