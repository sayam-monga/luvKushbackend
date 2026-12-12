import { createProductRequest } from '@wholesaleos/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { GST_RATES } from '../../components/product-edit';
import { Banner, Button, Card, Chips, ErrorBanner, Field, Input, LinkText, Row, Screen, SearchInput, SectionTitle, Sheet, T, Toggle } from '../../components/ui';
import { productsApi } from '../../lib/api/endpoints';
import { ApiError } from '../../lib/api/errors';
import { useFeatures } from '../../lib/auth';
import { haptic } from '../../lib/haptics';
import { colors } from '../../lib/theme';
import type { Unit } from '../../lib/api/types';

interface PackUnit { unitId: string; conversionFactor: string; sellingPrice: string }

export default function NewProductScreen() {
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
  const [detailsOpen, setDetailsOpen] = useState(false);
  const set = (k: keyof typeof v) => (t: string) => setV((s) => ({ ...s, [k]: t }));
  const setPack = (k: keyof PackUnit) => (t: string) => setPackUnit((s) => ({ ...s, [k]: t }));
  const setBaseUnit = (unitId: string) => {
    set('baseUnitId')(unitId);
    setPackUnit((s) => s.unitId === unitId ? { ...s, unitId: '' } : s);
    setAdditionalPacks((rows) => rows.map((u) => u.unitId === unitId ? { ...u, unitId: '' } : u));
  };
  const baseUnitCode = units.data?.find((u) => u.id === v.baseUnitId)?.code;
  const packUnitCode = units.data?.find((u) => u.id === packUnit.unitId)?.code;

  useEffect(() => {
    if (['hsnCode', 'taxRate', 'categoryId', 'brandId', 'lowStockThreshold', 'description', 'barcodes'].some((key) => errors[key])) setDetailsOpen(true);
  }, [errors]);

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
    onSuccess: (p) => { haptic.success(); void qc.invalidateQueries({ queryKey: ['products'] }); void qc.invalidateQueries({ queryKey: ['stock'] }); router.replace(`/products/${p.id}`); },
    onError: (e) => {
      if (e instanceof ApiError && e.issues.length) setErrors(Object.fromEntries(e.issues.map((i) => [i.path.split('.')[0], i.message])));
    },
  });

  return (
    <Screen footer={<Button label="Create product" variant="primary" loading={save.isPending} onPress={() => save.mutate()} />}>
      <SectionTitle first>Product basics</SectionTitle>
      <Field label="Product name" required error={errors.name}><Input value={v.name} onChangeText={set('name')} invalid={!!errors.name} accessibilityLabel="Product name" /></Field>
      <Field label="SKU" required error={errors.sku} hint="Letters, numbers, - _ ."><Input value={v.sku} onChangeText={(t) => set('sku')(t.toUpperCase())} autoCapitalize="characters" autoCorrect={false} invalid={!!errors.sku} accessibilityLabel="SKU" /></Field>

      <SectionTitle right={<LinkText label="Add a unit" onPress={() => router.push('/units')} />}>Units and pack sizes</SectionTitle>
      <T v="small" color={colors.muted} style={{ marginBottom: 12 }}>Choose the smallest unit you count in. You can sell or receive it in larger packs below.</T>
      <Field label={containsSubunits ? 'Smallest unit' : 'Stock unit'} required error={errors.baseUnitId} hint="Stock is always counted in this unit">
        {units.data?.length ? <UnitPicker label="Choose stock unit" value={v.baseUnitId} units={units.data} onChange={setBaseUnit} /> : <T color={colors.muted}>No units yet. Add one first.</T>}
      </Field>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 14, padding: 14, borderRadius: 10, backgroundColor: colors.subtle }}>
        <View style={{ flex: 1, gap: 3 }}><T weight="semibold">Contains subunits</T><T v="small" color={colors.muted}>For example, 1 box contains 50 pieces</T></View>
        <Toggle value={containsSubunits} onChange={(value) => { setContainsSubunits(value); if (!value) setAdditionalPacks([]); }} label="Contains subunits" />
      </View>
      <Field label={`Selling price per ${baseUnitCode ?? 'unit'} (₹)`} required error={errors.baseSellingPrice}><Input value={v.baseSellingPrice} onChangeText={set('baseSellingPrice')} keyboardType="decimal-pad" numeric invalid={!!errors.baseSellingPrice} accessibilityLabel="Selling price" /></Field>
      {containsSubunits && (
        <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 10, padding: 14, marginBottom: 12, marginTop: 8, backgroundColor: colors.surface }}>
          <T weight="semibold" style={{ marginBottom: 12 }}>Default pack conversion</T>
          <Field label="Primary pack unit">
            <UnitPicker label="Choose primary pack unit" value={packUnit.unitId} units={(units.data ?? []).filter((x) => x.id !== v.baseUnitId && !additionalPacks.some((u) => u.unitId === x.id))} onChange={setPack('unitId')} />
          </Field>
          <Field label={`${baseUnitCode ?? 'Subunits'} per ${packUnitCode ?? 'pack'}`}><Input value={packUnit.conversionFactor} keyboardType="decimal-pad" numeric onChangeText={setPack('conversionFactor')} accessibilityLabel="Subunits per pack" /></Field>
          <Field label="Price per pack (₹)"><Input value={packUnit.sellingPrice} keyboardType="decimal-pad" numeric onChangeText={setPack('sellingPrice')} accessibilityLabel="Pack price" /></Field>
          {packUnitCode && baseUnitCode && Number(packUnit.conversionFactor) > 0 ? <T weight="semibold" color={colors.accent}>{`1 ${packUnitCode} = ${packUnit.conversionFactor} ${baseUnitCode}`}</T> : null}
        </View>
      )}
      {containsSubunits && additionalPacks.map((u, i) => {
        const extraCode = units.data?.find((x) => x.id === u.unitId)?.code;
        return (
          <View key={i} style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 10, padding: 14, marginBottom: 12, backgroundColor: colors.surface }}>
            <Field label="Additional pack unit">
              <UnitPicker label="Choose additional pack unit" value={u.unitId} units={(units.data ?? []).filter((x) => x.id !== v.baseUnitId && x.id !== packUnit.unitId && !additionalPacks.some((other, j) => j !== i && other.unitId === x.id))} onChange={(unitId) => setAdditionalPacks((rows) => rows.map((x, j) => j === i ? { ...x, unitId } : x))} />
            </Field>
            <Field label={`${baseUnitCode ?? 'Subunits'} per ${extraCode ?? 'pack'}`}><Input value={u.conversionFactor} keyboardType="decimal-pad" numeric onChangeText={(t) => setAdditionalPacks((rows) => rows.map((x, j) => j === i ? { ...x, conversionFactor: t } : x))} accessibilityLabel="Subunits per additional pack" /></Field>
            <Field label="Price per pack (₹)"><Input value={u.sellingPrice} keyboardType="decimal-pad" numeric onChangeText={(t) => setAdditionalPacks((rows) => rows.map((x, j) => j === i ? { ...x, sellingPrice: t } : x))} accessibilityLabel="Additional pack price" /></Field>
            {extraCode && baseUnitCode && Number(u.conversionFactor) > 0 ? <T weight="semibold" color={colors.text2}>{`1 ${extraCode} = ${u.conversionFactor} ${baseUnitCode}`}</T> : null}
            <Button label="Remove pack unit" variant="ghost" onPress={() => setAdditionalPacks((rows) => rows.filter((_, j) => j !== i))} style={{ minHeight: 44 }} />
          </View>
        );
      })}
      {containsSubunits ? <Button label="Add another pack unit" onPress={() => setAdditionalPacks((rows) => [...rows, { unitId: '', conversionFactor: '', sellingPrice: '' }])} style={{ alignSelf: 'flex-start', minHeight: 44 }} /> : null}
      {errors.additionalUnits ? <T v="caption" color={colors.danger}>{errors.additionalUnits}</T> : null}
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: detailsOpen }} onPress={() => setDetailsOpen((open) => !open)} style={{ minHeight: 52, marginTop: 8, marginBottom: 8, borderTopWidth: 1, borderTopColor: colors.border, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <View><T weight="semibold">More details</T><T v="small" color={colors.muted}>Category, tax, alerts and codes</T></View>
        <T color={colors.accent}>{detailsOpen ? 'Hide' : 'Show'}</T>
      </Pressable>
      {detailsOpen ? <View>
        {cats.data?.length ? <Field label="Category"><Chips value={v.categoryId} onChange={set('categoryId')} options={[{ value: '', label: 'None' }, ...cats.data.map((c) => ({ value: c.id, label: c.name }))]} /></Field> : null}
        {brands.data?.length ? <Field label="Brand"><Chips value={v.brandId} onChange={set('brandId')} options={[{ value: '', label: 'None' }, ...brands.data.map((b) => ({ value: b.id, label: b.name }))]} /></Field> : null}
        {gst && <Field label="HSN code" error={errors.hsnCode} hint="4 to 8 digits"><Input value={v.hsnCode} onChangeText={set('hsnCode')} keyboardType="number-pad" accessibilityLabel="HSN code" /></Field>}
        {gst && <Field label="GST rate" required error={errors.taxRate}><Chips value={v.taxRate} onChange={set('taxRate')} options={GST_RATES.map((r) => ({ value: r, label: `${r}%` }))} /></Field>}
        <Field label="Low stock alert at" error={errors.lowStockThreshold} hint={`In ${baseUnitCode ?? 'stock'} units`}><Input value={v.lowStockThreshold} onChangeText={set('lowStockThreshold')} keyboardType="decimal-pad" numeric accessibilityLabel="Low stock alert" /></Field>
        <Field label="Description"><Input value={v.description} onChangeText={set('description')} multiline style={{ minHeight: 64, textAlignVertical: 'top' }} accessibilityLabel="Description" /></Field>
        <Field label="Barcodes / QR codes" hint="Separate with commas or spaces" error={errors.barcodes}><Input value={v.barcodes} onChangeText={set('barcodes')} autoCapitalize="none" autoCorrect={false} accessibilityLabel="Barcodes" /></Field>
      </View> : null}

      {save.isError && (save.error instanceof ApiError ? <ErrorBanner error={save.error} /> : <Banner tone="red">{save.error.message}</Banner>)}
    </Screen>
  );
}

function UnitPicker({ label, value, units, onChange }: { label: string; value: string; units: Unit[]; onChange: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const selected = units.find((unit) => unit.id === value);
  const matches = useMemo(() => {
    const query = search.trim().toLowerCase();
    return units.filter((unit) => !query || `${unit.code} ${unit.name}`.toLowerCase().includes(query));
  }, [search, units]);
  return <>
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: open }} onPress={() => { setSearch(''); setOpen(true); }} style={{ minHeight: 52, borderRadius: 8, borderWidth: 1, borderColor: colors.borderStrong, paddingHorizontal: 14, justifyContent: 'center', backgroundColor: colors.surface }}>
      <T weight={selected ? 'semibold' : 'regular'} color={selected ? colors.text : colors.muted}>{selected ? `${selected.code} · ${selected.name}` : 'Choose a unit'}</T>
    </Pressable>
    <Sheet open={open} onClose={() => setOpen(false)} title={label}>
      <SearchInput value={search} onChangeText={setSearch} placeholder="Search units" />
      {matches.length ? <Card>{matches.map((unit, i) => <Row key={unit.id} title={unit.code} subtitle={unit.name} right={unit.id === value ? <T weight="semibold" color={colors.accent}>Selected</T> : undefined} chevron={unit.id !== value} last={i === matches.length - 1} onPress={() => { onChange(unit.id); setOpen(false); }} />)}</Card> : <T color={colors.muted}>No matching units.</T>}
    </Sheet>
  </>;
}
