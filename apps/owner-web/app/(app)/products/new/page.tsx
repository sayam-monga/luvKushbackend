'use client';

import Link from 'next/link';
import { createProductRequest } from '@wholesaleos/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Alert, Button, Card, ErrorAlert, Field, Input, PageHeader, Select, Textarea } from '@/components/ui';
import { ApiError } from '@/lib/api/client';
import { productsApi } from '@/lib/api/endpoints';
import { useFeatures } from '@/lib/auth';

interface PackUnit { unitId: string; conversionFactor: string; sellingPrice: string }

export default function NewProductPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const { gst } = useFeatures();
  const units = useQuery({ queryKey: ['units'], queryFn: productsApi.units });
  const cats = useQuery({ queryKey: ['categories'], queryFn: productsApi.categories });
  const brands = useQuery({ queryKey: ['brands'], queryFn: productsApi.brands });
  const [v, setV] = useState({
    sku: '', name: '', description: '', categoryId: '', brandId: '', hsnCode: '', taxRate: '18',
    baseUnitId: '', baseSellingPrice: '', barcodes: '', lowStockThreshold: '',
  });
  const [containsSubunits, setContainsSubunits] = useState(false);
  const [packUnit, setPackUnit] = useState<PackUnit>({ unitId: '', conversionFactor: '', sellingPrice: '' });
  const [additionalPacks, setAdditionalPacks] = useState<PackUnit[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV((s) => ({ ...s, [k]: e.target.value }));
  const setPack = (k: keyof PackUnit) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setPackUnit((s) => ({ ...s, [k]: e.target.value }));
  const setBaseUnit = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const unitId = e.target.value;
    setV((s) => ({ ...s, baseUnitId: unitId }));
    setPackUnit((s) => s.unitId === unitId ? { ...s, unitId: '' } : s);
    setAdditionalPacks((rows) => rows.map((u) => u.unitId === unitId ? { ...u, unitId: '' } : u));
  };
  const baseUnitCode = units.data?.find((u) => u.id === v.baseUnitId)?.code;
  const packUnitCode = units.data?.find((u) => u.id === packUnit.unitId)?.code;

  const save = useMutation({
    mutationFn: async () => {
      setErrors({});
      const packFactor = Number(packUnit.conversionFactor);
      const packPrice = Number(packUnit.sellingPrice);
      if (containsSubunits && (!packUnit.unitId || !packUnit.conversionFactor.trim() || !Number.isFinite(packFactor) || packFactor <= 0 || !packUnit.sellingPrice.trim() || !Number.isFinite(packPrice) || packPrice < 0)) {
        setErrors({ additionalUnits: 'Choose the main pack unit, enter a positive subunit count, and enter its pack price.' });
        throw new Error('Complete the main pack conversion.');
      }
      const raw = {
        sku: v.sku, name: v.name, description: v.description || undefined, categoryId: v.categoryId || undefined,
        brandId: v.brandId || undefined, baseUnitId: v.baseUnitId,
        // With GST off the server taxes at 0; omit tax fields entirely
        ...(gst ? { hsnCode: v.hsnCode || undefined, taxRate: v.taxRate } : {}),
        baseSellingPrice: v.baseSellingPrice, lowStockThreshold: v.lowStockThreshold || undefined,
        additionalUnits: containsSubunits ? [
          { ...packUnit, isDefaultPack: true },
          ...additionalPacks.map((u) => ({ ...u, isDefaultPack: false })),
        ].filter((u) => u.unitId) : [],
        barcodes: v.barcodes.split(/[\s,]+/).map((b) => b.trim()).filter(Boolean),
      };
      const parsed = createProductRequest.safeParse(raw);
      if (!parsed.success) {
        setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
        throw new Error('Check the highlighted fields.');
      }
      setErrors({});
      return productsApi.create(parsed.data);
    },
    onSuccess: (p) => {
      qc.invalidateQueries({ queryKey: ['products'] });
      router.push(`/products/${p.id}`);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.issues.length) setErrors(Object.fromEntries(e.issues.map((i) => [i.path.split('.')[0], i.message])));
    },
  });

  return (
    <div className="max-w-3xl">
      <PageHeader title="New product" back={{ href: '/products', label: 'Products' }} />
      <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }} noValidate className="space-y-4">
        <Card className="grid gap-4 p-5 sm:grid-cols-2">
          <Field label="Product name" required error={errors.name} className="sm:col-span-2"><Input value={v.name} onChange={set('name')} autoFocus /></Field>
          <Field label="SKU" required error={errors.sku} hint="Letters, numbers, - _ ."><Input value={v.sku} onChange={set('sku')} className="font-mono uppercase" /></Field>
          {gst && <Field label="HSN code" error={errors.hsnCode} hint="4 to 8 digits"><Input value={v.hsnCode} onChange={set('hsnCode')} inputMode="numeric" /></Field>}
          <Field label="Category">
            <Select value={v.categoryId} onChange={set('categoryId')}><option value="">None</option>{cats.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
          </Field>
          <Field label="Brand">
            <Select value={v.brandId} onChange={set('brandId')}><option value="">None</option>{brands.data?.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select>
          </Field>
          {gst && (
            <Field label="GST rate" required error={errors.taxRate}>
              <Select value={v.taxRate} onChange={set('taxRate')}>{['0', '5', '12', '18', '28'].map((r) => <option key={r} value={r}>{r}%</option>)}</Select>
            </Field>
          )}
          <Field label="Low stock alert at" error={errors.lowStockThreshold} hint="In base units"><Input value={v.lowStockThreshold} onChange={set('lowStockThreshold')} inputMode="decimal" className="text-right tabular-nums" /></Field>
          <Field label="Description" className="sm:col-span-2"><Textarea rows={2} value={v.description} onChange={set('description')} /></Field>
        </Card>

        <Card className="space-y-4 p-5">
          <div className="flex items-baseline justify-between"><div className="text-xs font-medium uppercase tracking-wide text-zinc-500">Units and prices</div><Link href="/units" className="text-[12px] text-brand-700 hover:underline">Need another unit? Add one</Link></div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={containsSubunits ? 'Smallest unit (subunit)' : 'Unit'} required error={errors.baseUnitId} hint="Stock is counted in this unit">
              <Select value={v.baseUnitId} onChange={setBaseUnit}><option value="">Choose</option>{units.data?.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.code})</option>)}</Select>
            </Field>
            <Field label={`Selling price per ${baseUnitCode || 'unit'} (₹)`} required error={errors.baseSellingPrice}><Input value={v.baseSellingPrice} onChange={set('baseSellingPrice')} inputMode="decimal" className="text-right tabular-nums" /></Field>
          </div>
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-zinc-800">
            <input type="checkbox" checked={containsSubunits} onChange={(e) => setContainsSubunits(e.target.checked)} className="h-4 w-4 accent-brand-600" />
            Contains subunits
          </label>
          {containsSubunits && (
            <div className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_1fr]">
              <Field label="Pack unit">
                <Select value={packUnit.unitId} onChange={setPack('unitId')}>
                  <option value="">Choose</option>{units.data?.filter((x) => x.id !== v.baseUnitId && !additionalPacks.some((u) => u.unitId === x.id)).map((x) => <option key={x.id} value={x.id}>{x.name} ({x.code})</option>)}
                </Select>
              </Field>
              <Field label={`Subunits per ${packUnitCode || 'pack'}`}><Input value={packUnit.conversionFactor} inputMode="decimal" className="text-right tabular-nums" onChange={setPack('conversionFactor')} /></Field>
              <Field label="Pack price (₹)"><Input value={packUnit.sellingPrice} inputMode="decimal" className="text-right tabular-nums" onChange={setPack('sellingPrice')} /></Field>
            </div>
          )}
          {containsSubunits && packUnitCode && baseUnitCode && Number(packUnit.conversionFactor) > 0 && <p className="text-sm font-medium text-zinc-700">1 {packUnitCode} = {packUnit.conversionFactor} {baseUnitCode}</p>}
          {containsSubunits && additionalPacks.map((u, i) => (
            <div key={i} className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_1fr_auto]">
              <Field label="Additional pack unit">
                <Select value={u.unitId} onChange={(e) => setAdditionalPacks((rows) => rows.map((x, j) => j === i ? { ...x, unitId: e.target.value } : x))}>
                  <option value="">Choose</option>{units.data?.filter((x) => x.id !== v.baseUnitId && x.id !== packUnit.unitId && !additionalPacks.some((other, j) => j !== i && other.unitId === x.id)).map((x) => <option key={x.id} value={x.id}>{x.name} ({x.code})</option>)}
                </Select>
              </Field>
              <Field label={`Subunits per ${units.data?.find((x) => x.id === u.unitId)?.code ?? 'pack'}`}><Input value={u.conversionFactor} inputMode="decimal" className="text-right tabular-nums" onChange={(e) => setAdditionalPacks((rows) => rows.map((x, j) => j === i ? { ...x, conversionFactor: e.target.value } : x))} /></Field>
              <Field label="Pack price (₹)"><Input value={u.sellingPrice} inputMode="decimal" className="text-right tabular-nums" onChange={(e) => setAdditionalPacks((rows) => rows.map((x, j) => j === i ? { ...x, sellingPrice: e.target.value } : x))} /></Field>
              <Button variant="ghost" onClick={() => setAdditionalPacks((rows) => rows.filter((_, j) => j !== i))}>Remove</Button>
              {u.unitId && baseUnitCode && Number(u.conversionFactor) > 0 && <p className="sm:col-span-4 text-sm text-zinc-600">1 {units.data?.find((x) => x.id === u.unitId)?.code} = {u.conversionFactor} {baseUnitCode}</p>}
            </div>
          ))}
          {containsSubunits && <Button size="sm" onClick={() => setAdditionalPacks((rows) => [...rows, { unitId: '', conversionFactor: '', sellingPrice: '' }])}>Add another pack unit</Button>}
          {errors.additionalUnits && <p className="text-xs text-red-700">{errors.additionalUnits}</p>}
          <Field label="Barcodes / QR codes" hint="Separate with commas or spaces" error={errors.barcodes}><Input value={v.barcodes} onChange={set('barcodes')} /></Field>
        </Card>

        {save.isError && (save.error instanceof ApiError ? <ErrorAlert error={save.error} /> : <Alert tone="error">{save.error.message}</Alert>)}
        <div className="flex justify-end gap-2">
          <Button onClick={() => router.back()}>Cancel</Button>
          <Button type="submit" variant="primary" loading={save.isPending}>Create product</Button>
        </div>
      </form>
    </div>
  );
}
