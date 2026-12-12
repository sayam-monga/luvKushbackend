import { createProductRequest } from '@wholesaleos/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { GST_RATES } from '../../components/product-edit';
import { Banner, Button, Chips, ErrorBanner, Field, Input, LinkText, Screen, SectionTitle, T, Toggle } from '../../components/ui';
import { productsApi } from '../../lib/api/endpoints';
import { ApiError } from '../../lib/api/errors';
import { useFeatures } from '../../lib/auth';
import { haptic } from '../../lib/haptics';
import { colors } from '../../lib/theme';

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
  const set = (k: keyof typeof v) => (t: string) => setV((s) => ({ ...s, [k]: t }));
  const setPack = (k: keyof PackUnit) => (t: string) => setPackUnit((s) => ({ ...s, [k]: t }));
  const setBaseUnit = (unitId: string) => {
    set('baseUnitId')(unitId);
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
    onSuccess: (p) => { haptic.success(); void qc.invalidateQueries({ queryKey: ['products'] }); void qc.invalidateQueries({ queryKey: ['stock'] }); router.replace(`/products/${p.id}`); },
    onError: (e) => {
      if (e instanceof ApiError && e.issues.length) setErrors(Object.fromEntries(e.issues.map((i) => [i.path.split('.')[0], i.message])));
    },
  });

  return (
    <Screen footer={<Button label="Create product" variant="primary" loading={save.isPending} onPress={() => save.mutate()} />}>
      <Field label="Product name" required error={errors.name}><Input value={v.name} onChangeText={set('name')} invalid={!!errors.name} accessibilityLabel="Product name" /></Field>
      <Field label="SKU" required error={errors.sku} hint="Letters, numbers, - _ ."><Input value={v.sku} onChangeText={(t) => set('sku')(t.toUpperCase())} autoCapitalize="characters" autoCorrect={false} invalid={!!errors.sku} accessibilityLabel="SKU" /></Field>
      {gst && <Field label="HSN code" error={errors.hsnCode} hint="4 to 8 digits"><Input value={v.hsnCode} onChangeText={set('hsnCode')} keyboardType="number-pad" accessibilityLabel="HSN code" /></Field>}
      {gst && <Field label="GST rate" required error={errors.taxRate}><Chips value={v.taxRate} onChange={set('taxRate')} options={GST_RATES.map((r) => ({ value: r, label: `${r}%` }))} /></Field>}
      {cats.data && cats.data.length > 0 && (
        <Field label="Category"><Chips value={v.categoryId} onChange={set('categoryId')} options={[{ value: '', label: 'None' }, ...cats.data.map((c) => ({ value: c.id, label: c.name }))]} /></Field>
      )}
      {brands.data && brands.data.length > 0 && (
        <Field label="Brand"><Chips value={v.brandId} onChange={set('brandId')} options={[{ value: '', label: 'None' }, ...brands.data.map((b) => ({ value: b.id, label: b.name }))]} /></Field>
      )}
      <Field label="Low stock alert at" error={errors.lowStockThreshold} hint="In base units"><Input value={v.lowStockThreshold} onChangeText={set('lowStockThreshold')} keyboardType="decimal-pad" numeric accessibilityLabel="Low stock alert" /></Field>
      <Field label="Description"><Input value={v.description} onChangeText={set('description')} multiline style={{ minHeight: 64, textAlignVertical: 'top' }} accessibilityLabel="Description" /></Field>

      <SectionTitle right={<LinkText label="Add a unit" onPress={() => router.push('/units')} />}>Units and prices</SectionTitle>
      <Field label={containsSubunits ? 'Smallest unit (subunit)' : 'Unit'} required error={errors.baseUnitId} hint="Stock is counted in this unit">
        {units.data && units.data.length ? (
          <Chips value={v.baseUnitId} onChange={setBaseUnit} options={units.data.map((u) => ({ value: u.id, label: u.code }))} />
        ) : <T color={colors.muted}>No units yet. Add one first.</T>}
      </Field>
      <Field label={`Selling price per ${baseUnitCode ?? 'unit'} (₹)`} required error={errors.baseSellingPrice}><Input value={v.baseSellingPrice} onChangeText={set('baseSellingPrice')} keyboardType="decimal-pad" numeric invalid={!!errors.baseSellingPrice} accessibilityLabel="Selling price" /></Field>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 6 }}>
        <T>Contains subunits</T>
        <Toggle value={containsSubunits} onChange={setContainsSubunits} label="Contains subunits" />
      </View>
      {containsSubunits && (
        <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 8, padding: 12, marginBottom: 12, marginTop: 8, backgroundColor: colors.surface }}>
          <Field label="Pack unit">
            <Chips value={packUnit.unitId} onChange={setPack('unitId')}
              options={(units.data ?? []).filter((x) => x.id !== v.baseUnitId && !additionalPacks.some((u) => u.unitId === x.id)).map((x) => ({ value: x.id, label: x.code }))} />
          </Field>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}><Field label={`Subunits per ${packUnitCode ?? 'pack'}`}><Input value={packUnit.conversionFactor} keyboardType="decimal-pad" numeric onChangeText={setPack('conversionFactor')} accessibilityLabel="Subunits per pack" /></Field></View>
            <View style={{ flex: 1 }}><Field label="Pack price (₹)"><Input value={packUnit.sellingPrice} keyboardType="decimal-pad" numeric onChangeText={setPack('sellingPrice')} accessibilityLabel="Pack price" /></Field></View>
          </View>
          {packUnitCode && baseUnitCode && Number(packUnit.conversionFactor) > 0 ? <T weight="semibold" color={colors.text2}>{`1 ${packUnitCode} = ${packUnit.conversionFactor} ${baseUnitCode}`}</T> : null}
        </View>
      )}
      {containsSubunits && additionalPacks.map((u, i) => {
        const extraCode = units.data?.find((x) => x.id === u.unitId)?.code;
        return (
          <View key={i} style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 8, padding: 12, marginBottom: 12, backgroundColor: colors.surface }}>
            <Field label="Additional pack unit">
              <Chips value={u.unitId} onChange={(unitId) => setAdditionalPacks((rows) => rows.map((x, j) => j === i ? { ...x, unitId } : x))}
                options={(units.data ?? []).filter((x) => x.id !== v.baseUnitId && x.id !== packUnit.unitId && !additionalPacks.some((other, j) => j !== i && other.unitId === x.id)).map((x) => ({ value: x.id, label: x.code }))} />
            </Field>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}><Field label={`Subunits per ${extraCode ?? 'pack'}`}><Input value={u.conversionFactor} keyboardType="decimal-pad" numeric onChangeText={(t) => setAdditionalPacks((rows) => rows.map((x, j) => j === i ? { ...x, conversionFactor: t } : x))} accessibilityLabel="Subunits per additional pack" /></Field></View>
              <View style={{ flex: 1 }}><Field label="Pack price (₹)"><Input value={u.sellingPrice} keyboardType="decimal-pad" numeric onChangeText={(t) => setAdditionalPacks((rows) => rows.map((x, j) => j === i ? { ...x, sellingPrice: t } : x))} accessibilityLabel="Additional pack price" /></Field></View>
            </View>
            {extraCode && baseUnitCode && Number(u.conversionFactor) > 0 ? <T weight="semibold" color={colors.text2}>{`1 ${extraCode} = ${u.conversionFactor} ${baseUnitCode}`}</T> : null}
            <Button label="Remove pack unit" variant="ghost" small onPress={() => setAdditionalPacks((rows) => rows.filter((_, j) => j !== i))} />
          </View>
        );
      })}
      {containsSubunits ? <Button label="Add another pack unit" small onPress={() => setAdditionalPacks((rows) => [...rows, { unitId: '', conversionFactor: '', sellingPrice: '' }])} style={{ alignSelf: 'flex-start' }} /> : null}
      {errors.additionalUnits ? <T v="caption" color={colors.danger}>{errors.additionalUnits}</T> : null}
      <Field label="Barcodes / QR codes" hint="Separate with commas or spaces" error={errors.barcodes}><Input value={v.barcodes} onChangeText={set('barcodes')} autoCapitalize="none" autoCorrect={false} accessibilityLabel="Barcodes" /></Field>

      {save.isError && (save.error instanceof ApiError ? <ErrorBanner error={save.error} /> : <Banner tone="red">{save.error.message}</Banner>)}
    </Screen>
  );
}
