'use client';

import { createInvoiceRequest, type Invoice } from '@wholesaleos/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useFieldArray, useForm, useWatch, type Control, type UseFormSetValue } from 'react-hook-form';
import { ApiError, errorMessage } from '@/lib/api/client';
import { customersApi, invoicesApi, pricingApi, productsApi, type CreateInvoiceBody } from '@/lib/api/endpoints';
import type { Customer, Product } from '@/lib/api/types';
import { useAuth, useFeatures } from '@/lib/auth';
import { money, todayIso } from '@/lib/format';
import { useIdempotencyKey } from '@/lib/use-idempotency-key';
import { BalanceText } from './balance';
import { CustomerPicker, ProductPicker } from './pickers';
import { Alert, Button, Card, CardHeader, cn, Field, Input, Money, Select, Textarea } from './ui';

export interface LineValues {
  product: Product | null;
  unitId: string;
  quantity: string;
  unitPrice: string;
  discountPercent: string;
  /** From /pricing/resolve; used to tell whether the user overrode the price */
  resolvedPrice: string | null;
  resolvedDiscount: string | null;
  taxRate: string;
  priceEdited: boolean;
}

interface FormValues {
  customer: Customer | null;
  invoiceDate: string;
  dueDate: string;
  notes: string;
  lines: LineValues[];
}

const emptyLine = (): LineValues => ({
  product: null, unitId: '', quantity: '1', unitPrice: '', discountPercent: '0',
  resolvedPrice: null, resolvedDiscount: null, taxRate: '0', priceEdited: false,
});

const DECIMAL = /^\d+(\.\d{1,4})?$/;
const sameNumber = (a: string | null, b: string | null) => a !== null && b !== null && Number(a) === Number(b);

/** Client-side estimate only. The server computes the real figures (rounding, GST split, round-off). */
function estimateLine(l: LineValues, gst: boolean) {
  const q = Number(l.quantity) || 0;
  const p = Number(l.unitPrice) || 0;
  const d = Number(l.discountPercent) || 0;
  const taxable = q * p * (1 - d / 100);
  // With GST off the server taxes every line at 0
  const tax = gst ? (taxable * (Number(l.taxRate) || 0)) / 100 : 0;
  return { taxable, tax, total: taxable + tax };
}

function LineRow({
  index, control, setValue, customerId, onRemove, onEnter, productRef, canOverride, gst, lineError,
}: {
  index: number;
  control: Control<FormValues>;
  setValue: UseFormSetValue<FormValues>;
  customerId: string | undefined;
  onRemove: () => void;
  onEnter: () => void;
  productRef: (el: HTMLInputElement | null) => void;
  canOverride: boolean;
  gst: boolean;
  lineError?: string;
}) {
  const line = useWatch({ control, name: `lines.${index}` });
  const qtyRef = useRef<HTMLInputElement>(null);
  const product = line.product;
  const unit = product?.units.find((u) => u.unitId === line.unitId);

  const priceQ = useQuery({
    queryKey: ['price', customerId, product?.id, line.unitId],
    queryFn: () => pricingApi.resolve({ customerId: customerId!, productId: product!.id, unitId: line.unitId }),
    enabled: !!customerId && !!product && !!line.unitId,
    staleTime: 60_000,
  });

  // Prefill price/discount from the pricing engine unless the user typed their own
  useEffect(() => {
    const r = priceQ.data;
    if (!r) return;
    setValue(`lines.${index}.resolvedPrice`, r.unitPrice);
    setValue(`lines.${index}.resolvedDiscount`, r.discount);
    setValue(`lines.${index}.taxRate`, r.taxRate);
    if (!line.priceEdited) {
      setValue(`lines.${index}.unitPrice`, String(Number(r.unitPrice)));
      setValue(`lines.${index}.discountPercent`, String(Number(r.discount)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [priceQ.data]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      onEnter();
    }
  };

  const est = estimateLine(line, gst);
  const edited = !!product && line.priceEdited && line.resolvedPrice !== null;
  const rateChanged = edited && !sameNumber(line.unitPrice, line.resolvedPrice);
  const discChanged = edited && !sameNumber(line.discountPercent || '0', line.resolvedDiscount);
  const overridden = rateChanged || discChanged;

  return (
    <tr className="border-b border-zinc-100 align-top">
      <td className="px-2 py-1.5 text-xs text-zinc-400 tabular-nums pt-3.5">{index + 1}</td>
      <td className="px-2 py-1.5 min-w-[16rem]">
        <ProductPicker
          value={product}
          inputRef={productRef}
          invalid={!!lineError}
          onSelect={(p) => {
            const base = p.units.find((u) => u.isBase) ?? p.units[0];
            setValue(`lines.${index}.product`, p, { shouldDirty: true });
            setValue(`lines.${index}.unitId`, base?.unitId ?? p.baseUnitId);
            setValue(`lines.${index}.unitPrice`, base ? String(Number(base.sellingPrice)) : '');
            setValue(`lines.${index}.taxRate`, p.taxRate);
            setValue(`lines.${index}.priceEdited`, false);
            setTimeout(() => qtyRef.current?.select(), 0);
          }}
        />
        {product && (
          <div className="mt-0.5 text-[11px] text-zinc-500">
            {product.sku}{gst && product.hsnCode ? ` · HSN ${product.hsnCode}` : ''}{gst ? ` · GST ${Number(product.taxRate)}%` : ''}
          </div>
        )}
        {lineError && <div className="mt-0.5 text-[11px] text-red-600">{lineError}</div>}
      </td>
      <td className="px-2 py-1.5 w-24">
        <Input
          ref={qtyRef}
          inputMode="decimal"
          aria-label={`Quantity line ${index + 1}`}
          className={cn('text-right tabular-nums', line.quantity && !DECIMAL.test(line.quantity) && 'border-red-400')}
          value={line.quantity}
          onChange={(e) => setValue(`lines.${index}.quantity`, e.target.value, { shouldDirty: true })}
          onKeyDown={onKey}
        />
      </td>
      <td className="px-2 py-1.5 w-28">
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
            <option key={u.unitId} value={u.unitId}>
              {u.unitCode}{!u.isBase ? ` (${Number(u.conversionFactor)})` : ''}
            </option>
          ))}
        </Select>
      </td>
      <td className="px-2 py-1.5 w-32">
        <Input
          inputMode="decimal"
          aria-label={`Rate line ${index + 1}`}
          className={cn('text-right tabular-nums', rateChanged && 'border-amber-400 bg-amber-50')}
          value={line.unitPrice}
          disabled={!product}
          onChange={(e) => {
            setValue(`lines.${index}.unitPrice`, e.target.value, { shouldDirty: true });
            setValue(`lines.${index}.priceEdited`, true);
          }}
          onKeyDown={onKey}
        />
        {overridden ? (
          <div className="mt-0.5 whitespace-nowrap text-[11px] text-amber-700" title={canOverride ? undefined : 'Changing the list price may need approval'}>
            {rateChanged ? `List ${money(line.resolvedPrice)}` : `List disc ${Number(line.resolvedDiscount ?? 0)}%`}
          </div>
        ) : priceQ.data && priceQ.data.source !== 'DEFAULT' ? (
          <div className="mt-0.5 text-[11px] text-zinc-500">Customer price</div>
        ) : null}
      </td>
      <td className="px-2 py-1.5 w-20">
        <Input
          inputMode="decimal"
          aria-label={`Discount percent line ${index + 1}`}
          className={cn('text-right tabular-nums', discChanged && 'border-amber-400 bg-amber-50')}
          value={line.discountPercent}
          disabled={!product}
          onChange={(e) => {
            setValue(`lines.${index}.discountPercent`, e.target.value, { shouldDirty: true });
            setValue(`lines.${index}.priceEdited`, true);
          }}
          onKeyDown={onKey}
        />
      </td>
      <td className="px-2 py-1.5 w-32 pt-3.5 num text-zinc-700">
        {product ? <Money value={String(est.total)} /> : ''}
        {unit && !unit.isBase && <div className="text-[11px] text-zinc-400">{Number(line.quantity) * Number(unit.conversionFactor) || 0} base units</div>}
      </td>
      <td className="px-1 py-1.5 w-8 pt-2.5">
        <button type="button" onClick={onRemove} className="rounded p-1 text-zinc-400 hover:bg-red-50 hover:text-red-600" aria-label={`Remove line ${index + 1}`} tabIndex={-1}>
          ✕
        </button>
      </td>
    </tr>
  );
}

/** Turns an invoice error into a banner, with special handling for the cases the user can fix. */
function SubmitError({ error, onResetPrices }: { error: unknown; onResetPrices: () => void }) {
  if (!(error instanceof ApiError)) return <Alert tone="error">{errorMessage(error)}</Alert>;
  if (error.code === 'PRICE_OVERRIDE_DENIED') {
    return (
      <Alert tone="error" title="Price change not allowed">
        {error.message} You can only bill at the list price.{' '}
        <button type="button" className="font-medium underline" onClick={onResetPrices}>Reset all rates to list price</button>
      </Alert>
    );
  }
  if (error.code === 'INSUFFICIENT_STOCK') {
    const b = error.body as { physical?: string; requested?: string; sku?: string; productName?: string };
    return (
      <Alert tone="error" title="Not enough stock">
        {error.message}
        {b.requested && b.physical && (
          <> Requested {Number(b.requested)}, in stock {Number(b.physical)} (base units).</>
        )}{' '}
        Reduce the quantity, or save as a draft and post after stock arrives.
      </Alert>
    );
  }
  return <Alert tone="error">{errorMessage(error)}</Alert>;
}

export function InvoiceForm({
  initialCustomerId, invoice, initialLines,
}: { initialCustomerId?: string | null; invoice?: Invoice; initialLines?: LineValues[] }) {
  const router = useRouter();
  const qc = useQueryClient();
  const { can } = useAuth();
  const { gst } = useFeatures();
  const isEdit = !!invoice;
  const idem = useIdempotencyKey();
  const productRefs = useRef<(HTMLInputElement | null)[]>([]);
  const [localError, setLocalError] = useState<string | null>(null);
  const [lineErrors, setLineErrors] = useState<Record<number, string>>({});
  const [scan, setScan] = useState('');
  const [scanMsg, setScanMsg] = useState<string | null>(null);

  const { control, setValue, getValues, handleSubmit, register, watch } = useForm<FormValues>({
    defaultValues: {
      customer: null,
      invoiceDate: invoice?.invoiceDate.slice(0, 10) ?? todayIso(),
      dueDate: invoice?.dueDate?.slice(0, 10) ?? '',
      notes: invoice?.notes ?? '',
      lines: initialLines?.length ? initialLines : [emptyLine()],
    },
  });
  const { fields, append, remove } = useFieldArray({ control, name: 'lines' });
  const customer = watch('customer');
  const lines = useWatch({ control, name: 'lines' });

  const prefillId = invoice?.customerId ?? initialCustomerId ?? null;
  const prefill = useQuery({ queryKey: ['customer', prefillId], queryFn: () => customersApi.get(prefillId!), enabled: !!prefillId });
  useEffect(() => {
    if (prefill.data && !getValues('customer')) setValue('customer', prefill.data);
  }, [prefill.data, getValues, setValue]);

  const outstanding = useQuery({
    queryKey: ['outstanding', customer?.id],
    queryFn: () => customersApi.outstanding(customer!.id),
    enabled: !!customer && can('invoice.read'),
  });

  const estimate = useMemo(() => {
    let taxable = 0, tax = 0;
    for (const l of lines) {
      if (!l.product) continue;
      const e = estimateLine(l, gst);
      taxable += e.taxable;
      tax += e.tax;
    }
    return { taxable, tax, total: taxable + tax, count: lines.filter((l) => l.product).length };
  }, [lines, gst]);

  const addLineAndFocus = () => {
    const ls = getValues('lines');
    const emptyIdx = ls.findIndex((l) => !l.product);
    if (emptyIdx >= 0) {
      productRefs.current[emptyIdx]?.focus();
      return;
    }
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
        // Scanning the same item again counts one more, like a shop counter
        const q = Number(ls[existing].quantity) || 0;
        setValue(`lines.${existing}.quantity`, String(q + 1), { shouldDirty: true });
      } else {
        const line: LineValues = {
          ...emptyLine(), product: p, unitId: base?.unitId ?? p.baseUnitId,
          unitPrice: base ? String(Number(base.sellingPrice)) : '', taxRate: p.taxRate,
        };
        const emptyIdx = ls.findIndex((l) => !l.product);
        if (emptyIdx >= 0) setValue(`lines.${emptyIdx}`, line, { shouldDirty: true });
        else append(line, { shouldFocus: false });
      }
      setScanMsg(`Added ${p.name}`);
      setScan('');
    } catch (e) {
      setScanMsg(e instanceof ApiError && e.status === 404 ? `No product with code "${code}"` : errorMessage(e));
    }
  };

  const resetPrices = () => {
    getValues('lines').forEach((l, i) => {
      if (!l.product || l.resolvedPrice === null) return;
      setValue(`lines.${i}.unitPrice`, String(Number(l.resolvedPrice)));
      setValue(`lines.${i}.discountPercent`, String(Number(l.resolvedDiscount ?? 0)));
      setValue(`lines.${i}.priceEdited`, false);
    });
    save.reset();
  };

  const buildBody = (v: FormValues, post: boolean): CreateInvoiceBody | null => {
    setLocalError(null);
    const errs: Record<number, string> = {};
    const items: CreateInvoiceBody['items'] = [];
    v.lines.forEach((l, i) => {
      if (!l.product) return;
      if (!DECIMAL.test(l.quantity) || Number(l.quantity) <= 0) errs[i] = 'Enter a quantity above 0';
      else if (l.unitPrice === '' || !DECIMAL.test(l.unitPrice)) errs[i] = 'Enter a valid rate';
      else if (!DECIMAL.test(l.discountPercent || '0') || Number(l.discountPercent) > 100) errs[i] = 'Discount must be 0 to 100';
      const priceChanged = l.resolvedPrice === null || !sameNumber(l.unitPrice, l.resolvedPrice);
      const discChanged = l.resolvedDiscount === null || !sameNumber(l.discountPercent || '0', l.resolvedDiscount);
      items.push({
        productId: l.product.id,
        unitId: l.unitId,
        quantity: l.quantity,
        // Only send what the user changed so an untouched line never trips the override permission
        ...(l.priceEdited && priceChanged ? { unitPrice: l.unitPrice } : {}),
        ...(l.priceEdited && discChanged ? { discountPercent: l.discountPercent || '0' } : {}),
      });
    });
    setLineErrors(errs);
    if (!v.customer) { setLocalError('Choose a customer.'); return null; }
    if (!items.length) { setLocalError('Add at least one item.'); return null; }
    if (Object.keys(errs).length) { setLocalError('Fix the highlighted lines.'); return null; }
    const body: CreateInvoiceBody = {
      customerId: v.customer.id,
      invoiceDate: v.invoiceDate || undefined,
      dueDate: v.dueDate || undefined,
      items,
      notes: v.notes.trim() || undefined,
      post,
    };
    const check = createInvoiceRequest.safeParse(body);
    if (!check.success) {
      setLocalError(check.error.issues.map((i) => i.message).join('. '));
      return null;
    }
    return body;
  };

  const save = useMutation({
    mutationFn: async ({ body, post }: { body: CreateInvoiceBody; post: boolean }) => {
      if (isEdit) {
        const { customerId: _c, post: _p, ...rest } = body;
        let inv = await invoicesApi.update(invoice!.id, { ...rest, version: invoice!.version });
        if (post) inv = await invoicesApi.post(inv.id);
        return inv;
      }
      return invoicesApi.create(body, idem.get());
    },
    onSuccess: (inv) => {
      idem.settle();
      qc.setQueryData(['invoice', inv.id], inv);
      for (const k of ['invoices', 'ledger', 'outstanding', 'outstanding-report', 'dashboard', 'stock']) qc.invalidateQueries({ queryKey: [k] });
      router.push(`/invoices/${inv.id}${inv.warnings?.length ? '?w=1' : ''}`);
    },
    onError: (e) => idem.settle(e),
  });

  const submit = (post: boolean) =>
    handleSubmit((v) => {
      const body = buildBody(v, post);
      if (body) save.mutate({ body, post });
    })();

  return (
    <form
      onSubmit={(e) => { e.preventDefault(); submit(false); }}
      onKeyDown={(e) => {
        // Ctrl/Cmd+Enter = save & post, the most common action at a billing counter
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); if (can('invoice.post')) submit(true); }
      }}
      className="max-w-[1200px] space-y-4"
    >
      <Card>
        <div className="grid gap-3 p-4 md:grid-cols-[2fr_1fr_1fr]">
          <Field label="Customer" required htmlFor="inv-customer">
            {isEdit ? (
              <Input id="inv-customer" value={customer ? `${customer.name} (${customer.code})` : 'Loading…'} disabled />
            ) : (
              <CustomerPicker
                id="inv-customer"
                value={customer}
                autoFocus={!initialCustomerId}
                invalid={localError === 'Choose a customer.'}
                onSelect={(c) => {
                  setValue('customer', c);
                  setTimeout(() => productRefs.current[0]?.focus(), 0);
                }}
              />
            )}
          </Field>
          <Field label="Bill date" htmlFor="inv-date"><Input id="inv-date" type="date" {...register('invoiceDate')} /></Field>
          <Field label="Due date" hint={customer?.paymentTermsDays != null ? `Blank = ${customer.paymentTermsDays} days credit` : 'Blank = customer terms'} htmlFor="inv-due">
            <Input id="inv-due" type="date" {...register('dueDate')} />
          </Field>
        </div>
        {customer && (
          <div className="flex flex-wrap gap-x-6 gap-y-1 border-t border-zinc-100 bg-zinc-50 px-4 py-2 text-xs text-zinc-600">
            {gst && (customer.gstin ? <span>GSTIN <span className="font-mono">{customer.gstin}</span></span> : <span>Unregistered (B2C)</span>)}
            {outstanding.data && <BalanceText balance={outstanding.data.balance} />}
            {outstanding.data && Number(outstanding.data.overdueAmount) > 0 && <span className="text-red-700">Overdue <Money value={outstanding.data.overdueAmount} className="font-semibold" /></span>}
          </div>
        )}
      </Card>

      <Card>
        <CardHeader
          title="Items"
          actions={
            <div className="flex items-center gap-2">
              {scanMsg && <span className={cn('text-xs', scanMsg.startsWith('Added') ? 'text-emerald-700' : 'text-red-600')}>{scanMsg}</span>}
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
            <thead className="border-b border-zinc-200 bg-white text-left text-[12px] font-medium text-zinc-500">
              <tr>
                <th className="px-2 py-2 w-8">#</th>
                <th className="px-2 py-2">Product</th>
                <th className="px-2 py-2 text-right">Qty</th>
                <th className="px-2 py-2">Unit</th>
                <th className="px-2 py-2 text-right">Rate (₹)</th>
                <th className="px-2 py-2 text-right">Disc %</th>
                <th className="px-2 py-2 text-right">Amount*</th>
                <th className="w-8" />
              </tr>
            </thead>
            <tbody>
              {fields.map((f, i) => (
                <LineRow
                  key={f.id}
                  index={i}
                  control={control}
                  setValue={setValue}
                  customerId={customer?.id}
                  canOverride={can('pricing.override')}
                  gst={gst}
                  lineError={lineErrors[i]}
                  productRef={(el) => { productRefs.current[i] = el; }}
                  onEnter={addLineAndFocus}
                  onRemove={() => {
                    if (fields.length === 1) setValue('lines.0', emptyLine());
                    else remove(i);
                  }}
                />
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-start justify-between gap-4 border-t border-zinc-200 p-3">
          <div className="space-y-1">
            <Button size="sm" onClick={addLineAndFocus}>+ Add item</Button>
            <p className="text-[11px] text-zinc-500">Enter on qty, rate or discount adds a row. Ctrl+Enter saves and posts.</p>
          </div>
          <div className="min-w-[16rem] text-sm">
            {gst && (
              <>
                <div className="flex justify-between gap-6 py-0.5 text-zinc-600"><span>Taxable value</span><Money value={String(estimate.taxable)} /></div>
                <div className="flex justify-between gap-6 py-0.5 text-zinc-600"><span>GST</span><Money value={String(estimate.tax)} /></div>
              </>
            )}
            <div className={cn('flex justify-between gap-6 text-base font-semibold', gst && 'mt-1 border-t border-zinc-200 pt-1.5')}>
              <span>Total</span><Money value={String(estimate.total)} />
            </div>
            <p className="mt-1 text-right text-[11px] text-zinc-500">
              *Estimate. {gst ? 'Final GST and round-off are calculated when saved.' : 'Final amount and round-off are calculated when saved.'}
            </p>
          </div>
        </div>
      </Card>

      <Card className="p-4">
        <Field label="Notes (printed on the bill)"><Textarea rows={2} {...register('notes')} /></Field>
      </Card>

      {(localError || save.isError) && (
        <div className="space-y-2">
          {localError && <Alert tone="error">{localError}</Alert>}
          {save.isError && <SubmitError error={save.error} onResetPrices={resetPrices} />}
        </div>
      )}

      <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center justify-end gap-2 border-t border-zinc-200 bg-white px-4 py-3 lg:-mx-8 lg:px-8">
        <span className="mr-auto text-sm text-zinc-600">
          {estimate.count} item{estimate.count === 1 ? '' : 's'} · Estimated <Money value={String(estimate.total)} className="font-semibold text-zinc-900" />
        </span>
        <Button onClick={() => router.back()} disabled={save.isPending}>Cancel</Button>
        <Button type="submit" loading={save.isPending && !save.variables?.post} disabled={save.isPending}>Save draft</Button>
        {can('invoice.post') && (
          <Button variant="primary" loading={save.isPending && !!save.variables?.post} disabled={save.isPending} onClick={() => submit(true)}>
            Save &amp; post
          </Button>
        )}
      </div>
    </form>
  );
}
