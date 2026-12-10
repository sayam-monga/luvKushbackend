import { createInvoiceRequest, type Invoice } from '@wholesaleos/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { customersApi, invoicesApi, pricingApi, productsApi, type CreateInvoiceBody } from '../lib/api/endpoints';
import { ApiError, errorMessage } from '../lib/api/errors';
import type { Customer, Product } from '../lib/api/types';
import { useAuth, useFeatures } from '../lib/auth';
import { isValidIsoDate, money, num, todayIso } from '../lib/format';
import { haptic } from '../lib/haptics';
import { useIdempotencyKey } from '../lib/hooks/use-idempotency-key';
import { addOrIncrement, buildItems, sameNumber, type LineValues } from '../lib/invoice-lines';
import { estimateLine, estimateTotals } from '../lib/money';
import { invalidateMoney } from '../lib/invalidate';
import { colors, hairline, TOUCH } from '../lib/theme';
import { BalanceText } from './balance';
import { CustomerPickerSheet, ProductPickerSheet } from './pickers';
import { ScannerModal } from './scanner';
import { Banner, Button, Card, Chips, DateInput, EmptyState, Field, Input, LinkText, Money, Screen, SectionTitle, T } from './ui';

function LineCard({
  index, line, customerId, gst, canOverride, error, onChange, onRemove,
}: {
  index: number; line: LineValues; customerId: string | undefined; gst: boolean; canOverride: boolean; error?: string;
  onChange: (patch: Partial<LineValues>) => void; onRemove: () => void;
}) {
  const product = line.product;
  const unit = product.units.find((u) => u.unitId === line.unitId);
  const priceQ = useQuery({
    queryKey: ['price', customerId, product.id, line.unitId],
    queryFn: () => pricingApi.resolve({ customerId: customerId!, productId: product.id, unitId: line.unitId }),
    enabled: !!customerId,
    staleTime: 60_000,
  });

  // Prefill price/discount from the pricing engine unless the user typed their own
  const r = priceQ.data;
  useEffect(() => {
    if (!r) return;
    onChange({
      resolvedPrice: r.unitPrice, resolvedDiscount: r.discount, taxRate: r.taxRate,
      ...(!line.priceEdited ? { unitPrice: String(Number(r.unitPrice)), discountPercent: String(Number(r.discount)) } : {}),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r]);

  const est = estimateLine(line, gst);
  const edited = line.priceEdited && line.resolvedPrice !== null;
  const rateChanged = edited && !sameNumber(line.unitPrice, line.resolvedPrice);
  const discChanged = edited && !sameNumber(line.discountPercent || '0', line.resolvedDiscount);
  const bump = (d: number) => onChange({ quantity: String(Math.max(0, (Number(line.quantity) || 0) + d)) });

  return (
    <Card padded style={{ marginBottom: 10, borderColor: error ? colors.danger : colors.border }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
        <View style={{ flex: 1 }}>
          <T weight="medium" numberOfLines={2}>{product.name}</T>
          <T v="caption" color={colors.muted}>
            {product.sku}{gst && product.hsnCode ? ` · HSN ${product.hsnCode}` : ''}{gst ? ` · GST ${Number(line.taxRate)}%` : ''}
          </T>
        </View>
        <Pressable onPress={onRemove} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Remove ${product.name}`} style={{ minHeight: 32, justifyContent: 'center' }}>
          <T v="small" weight="medium" color={colors.danger}>Remove</T>
        </Pressable>
      </View>

      {product.units.length > 1 && (
        <View style={{ marginTop: 10 }}>
          <Chips
            value={line.unitId}
            onChange={(unitId) => {
              const u = product.units.find((x) => x.unitId === unitId);
              onChange({ unitId, priceEdited: false, resolvedPrice: null, resolvedDiscount: null, ...(u ? { unitPrice: String(Number(u.sellingPrice)) } : {}) });
            }}
            options={product.units.map((u) => ({ value: u.unitId, label: `${u.unitCode}${!u.isBase ? ` (${Number(u.conversionFactor)})` : ''}` }))}
          />
        </View>
      )}

      <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
        <View style={{ flex: 1.3 }}>
          <T v="caption" color={colors.muted} style={{ marginBottom: 4 }}>{`Qty${unit && product.units.length === 1 ? ` (${unit.unitCode})` : ''}`}</T>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Pressable onPress={() => bump(-1)} accessibilityRole="button" accessibilityLabel="Decrease quantity" style={stepper}><T weight="medium">-</T></Pressable>
            <View style={{ flex: 1 }}>
              <Input value={line.quantity} onChangeText={(t) => onChange({ quantity: t.replace(/[^\d.]/g, '') })} keyboardType="decimal-pad" numeric accessibilityLabel={`Quantity line ${index + 1}`} invalid={!!error && /quantity/i.test(error)} selectTextOnFocus />
            </View>
            <Pressable onPress={() => bump(1)} accessibilityRole="button" accessibilityLabel="Increase quantity" style={stepper}><T weight="medium">+</T></Pressable>
          </View>
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
        <View style={{ flex: 1 }}>
          <T v="caption" color={colors.muted} style={{ marginBottom: 4 }}>Rate (₹)</T>
          <Input
            value={line.unitPrice}
            onChangeText={(t) => onChange({ unitPrice: t.replace(/[^\d.]/g, ''), priceEdited: true })}
            keyboardType="decimal-pad" numeric accessibilityLabel={`Rate line ${index + 1}`}
            style={rateChanged ? { borderColor: colors.warn, backgroundColor: colors.warnSoft } : undefined}
          />
        </View>
        <View style={{ flex: 1 }}>
          <T v="caption" color={colors.muted} style={{ marginBottom: 4 }}>Discount %</T>
          <Input
            value={line.discountPercent}
            onChangeText={(t) => onChange({ discountPercent: t.replace(/[^\d.]/g, ''), priceEdited: true })}
            keyboardType="decimal-pad" numeric accessibilityLabel={`Discount percent line ${index + 1}`}
            style={discChanged ? { borderColor: colors.warn, backgroundColor: colors.warnSoft } : undefined}
          />
        </View>
      </View>
      {rateChanged || discChanged ? (
        <T v="caption" color={colors.warn} style={{ marginTop: 6 }}>
          {rateChanged ? `List price ${money(line.resolvedPrice)}` : `List discount ${Number(line.resolvedDiscount ?? 0)}%`}
          {canOverride ? '' : '. Changing the list price may need approval.'}
        </T>
      ) : priceQ.data && priceQ.data.source !== 'DEFAULT' ? (
        <T v="caption" color={colors.muted} style={{ marginTop: 6 }}>Customer price</T>
      ) : null}
      {error ? <T v="caption" color={colors.danger} style={{ marginTop: 6 }}>{error}</T> : null}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 10, paddingTop: 10, borderTopWidth: hairline, borderTopColor: colors.border }}>
        <T v="small" color={colors.muted}>{unit && !unit.isBase ? `${(Number(line.quantity) || 0) * Number(unit.conversionFactor)} base units` : 'Amount (estimate)'}</T>
        <Money value={est.total} weight="semibold" />
      </View>
    </Card>
  );
}

const stepper = {
  width: TOUCH, height: TOUCH, borderRadius: 8, borderWidth: hairline, borderColor: colors.borderStrong, alignItems: 'center' as const, justifyContent: 'center' as const, backgroundColor: colors.surface,
};

/** Turns an invoice error into a banner, with special handling for the cases the user can fix. */
function SubmitError({ error, onResetPrices }: { error: unknown; onResetPrices: () => void }) {
  if (error instanceof ApiError && error.code === 'PRICE_OVERRIDE_DENIED') {
    return (
      <Banner tone="red" title="Price change not allowed">
        <T v="small" color={colors.danger}>{error.message} You can only bill at the list price.</T>
        <LinkText label="Reset all rates to list price" onPress={onResetPrices} color={colors.danger} />
      </Banner>
    );
  }
  if (error instanceof ApiError && error.code === 'INSUFFICIENT_STOCK') {
    const b = error.body as { physical?: string; requested?: string };
    return (
      <Banner tone="red" title="Not enough stock">
        {`${error.message}${b.requested && b.physical ? ` Requested ${Number(b.requested)}, in stock ${Number(b.physical)} (base units).` : ''} Reduce the quantity, or save as a draft and post after stock arrives.`}
      </Banner>
    );
  }
  return <Banner tone="red">{errorMessage(error)}</Banner>;
}

export function InvoiceForm({ initialCustomerId, invoice, initialLines }: { initialCustomerId?: string | null; invoice?: Invoice; initialLines?: LineValues[] }) {
  const router = useRouter();
  const qc = useQueryClient();
  const { can } = useAuth();
  const { gst } = useFeatures();
  const isEdit = !!invoice;
  const idem = useIdempotencyKey();

  const [customer, setCustomer] = useState<Customer | null>(null);
  const [invoiceDate, setInvoiceDate] = useState(invoice?.invoiceDate.slice(0, 10) ?? todayIso());
  const [dueDate, setDueDate] = useState(invoice?.dueDate?.slice(0, 10) ?? '');
  const [notes, setNotes] = useState(invoice?.notes ?? '');
  const [lines, setLines] = useState<LineValues[]>(initialLines ?? []);
  const [localError, setLocalError] = useState<string | null>(null);
  const [lineErrors, setLineErrors] = useState<Record<number, string>>({});
  const [pickCustomer, setPickCustomer] = useState(false);
  const [pickProduct, setPickProduct] = useState(false);
  const [scanning, setScanning] = useState(false);

  const prefillId = invoice?.customerId ?? initialCustomerId ?? null;
  const prefill = useQuery({ queryKey: ['customer', prefillId], queryFn: () => customersApi.get(prefillId!), enabled: !!prefillId });
  useEffect(() => { if (prefill.data && !customer) setCustomer(prefill.data); }, [prefill.data, customer]);

  const outstanding = useQuery({
    queryKey: ['outstanding', customer?.id],
    queryFn: () => customersApi.outstanding(customer!.id),
    enabled: !!customer && can('invoice.read'),
  });

  const estimate = useMemo(() => estimateTotals(lines, gst), [lines, gst]);

  const patchLine = (i: number) => (patch: Partial<LineValues>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const addProduct = (p: Product) => setLines((ls) => addOrIncrement(ls, p));

  const resetPrices = () => {
    setLines((ls) => ls.map((l) => (l.resolvedPrice === null ? l : { ...l, unitPrice: String(Number(l.resolvedPrice)), discountPercent: String(Number(l.resolvedDiscount ?? 0)), priceEdited: false })));
    save.reset();
  };

  const buildBody = (post: boolean): CreateInvoiceBody | null => {
    setLocalError(null);
    const { items, errors } = buildItems(lines);
    setLineErrors(errors);
    if (!customer) { setLocalError('Choose a customer.'); return null; }
    if (!items.length) { setLocalError('Add at least one item.'); return null; }
    if (Object.keys(errors).length) { setLocalError('Fix the highlighted items.'); return null; }
    if (!isValidIsoDate(invoiceDate)) { setLocalError('Bill date must look like 2026-04-01.'); return null; }
    if (dueDate && !isValidIsoDate(dueDate)) { setLocalError('Due date must look like 2026-04-01, or leave it blank.'); return null; }
    const body: CreateInvoiceBody = {
      customerId: customer.id, invoiceDate: invoiceDate || undefined, dueDate: dueDate || undefined,
      items, notes: notes.trim() || undefined, post,
    };
    const check = createInvoiceRequest.safeParse(body);
    if (!check.success) { setLocalError(check.error.issues.map((i) => i.message).join('. ')); return null; }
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
      haptic.success();
      qc.setQueryData(['invoice', inv.id], inv);
      invalidateMoney(qc);
      router.replace(`/invoices/${inv.id}`);
    },
    onError: (e) => idem.settle(e),
  });

  const submit = (post: boolean) => {
    const body = buildBody(post);
    if (body) save.mutate({ body, post });
  };

  return (
    <Screen
      footer={
        <View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10 }}>
            <T v="small" color={colors.text2}>{`${lines.length} item${lines.length === 1 ? '' : 's'}, estimated`}</T>
            <Money value={estimate.total} weight="semibold" />
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button label="Save draft" flex loading={save.isPending && !save.variables?.post} disabled={save.isPending} onPress={() => submit(false)} />
            {can('invoice.post') && <Button label="Save & post" variant="primary" flex loading={save.isPending && !!save.variables?.post} disabled={save.isPending} onPress={() => submit(true)} />}
          </View>
        </View>
      }
    >
      <SectionTitle first>Customer</SectionTitle>
      {isEdit ? (
        <Card padded><T weight="medium">{customer ? `${customer.name} (${customer.code})` : 'Loading...'}</T></Card>
      ) : (
        <Pressable onPress={() => setPickCustomer(true)} accessibilityRole="button" accessibilityLabel="Choose customer">
          <Card padded style={{ minHeight: TOUCH, borderColor: localError === 'Choose a customer.' ? colors.danger : colors.border }}>
            {customer ? (
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View style={{ flex: 1 }}><T weight="medium">{customer.name}</T><T v="caption" color={colors.muted}>{customer.code}</T></View>
                <T v="small" weight="medium" color={colors.accent}>Change</T>
              </View>
            ) : <T color={colors.accent} weight="medium">Choose customer</T>}
          </Card>
        </Pressable>
      )}
      {customer && (
        <View style={{ marginTop: 8, flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
          {gst && <T v="caption" color={colors.muted}>{customer.gstin ? `GSTIN ${customer.gstin}` : 'Unregistered (B2C)'}</T>}
          {outstanding.data && <BalanceText balance={outstanding.data.balance} align="left" />}
          {outstanding.data && num(outstanding.data.overdueAmount) > 0 && <T v="small" color={colors.danger} num>Overdue <Money value={outstanding.data.overdueAmount} v="small" weight="medium" color={colors.danger} /></T>}
        </View>
      )}

      <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
        <View style={{ flex: 1 }}><Field label="Bill date"><DateInput value={invoiceDate} onChange={setInvoiceDate} accessibilityLabel="Bill date" /></Field></View>
        <View style={{ flex: 1 }}>
          <Field label="Due date" hint={customer?.paymentTermsDays != null ? `Blank = ${customer.paymentTermsDays} days credit` : 'Blank = customer terms'}>
            <DateInput value={dueDate} onChange={setDueDate} accessibilityLabel="Due date" />
          </Field>
        </View>
      </View>

      <SectionTitle>Items</SectionTitle>
      <View style={{ flexDirection: 'row', gap: 10, marginBottom: 12 }}>
        <Button label="Add item" variant="primary" flex onPress={() => setPickProduct(true)} />
        <Button label="Scan" flex onPress={() => setScanning(true)} />
      </View>
      {lines.length === 0 ? (
        <Card><EmptyState title="No items yet. Add one, or scan a barcode." /></Card>
      ) : lines.map((l, i) => (
        <LineCard
          key={`${l.product.id}-${i}`} index={i} line={l} customerId={customer?.id} gst={gst} canOverride={can('pricing.override')}
          error={lineErrors[i]} onChange={patchLine(i)} onRemove={() => setLines((ls) => ls.filter((_, j) => j !== i))}
        />
      ))}

      {lines.length > 0 && (
        <Card padded style={{ marginTop: 4 }}>
          {gst && (
            <>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><T v="small" color={colors.muted}>Taxable value</T><Money value={estimate.taxable} v="small" /></View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 }}><T v="small" color={colors.muted}>GST</T><Money value={estimate.tax} v="small" /></View>
            </>
          )}
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: gst ? 6 : 0 }}>
            <T weight="semibold">Estimated total</T><Money value={estimate.total} weight="semibold" />
          </View>
          <T v="caption" color={colors.muted} style={{ marginTop: 6 }}>
            {`Estimate only. ${gst ? 'Final GST and round-off' : 'The final amount and round-off'} are calculated when saved.`}
          </T>
        </Card>
      )}

      <View style={{ marginTop: 16 }}>
        <Field label="Notes (printed on the bill)"><Input value={notes} onChangeText={setNotes} multiline style={{ minHeight: 72, textAlignVertical: 'top' }} accessibilityLabel="Notes" /></Field>
      </View>

      {localError && <Banner tone="red">{localError}</Banner>}
      {save.isError && <SubmitError error={save.error} onResetPrices={resetPrices} />}

      <CustomerPickerSheet open={pickCustomer} onClose={() => setPickCustomer(false)} onSelect={setCustomer} />
      <ProductPickerSheet open={pickProduct} onClose={() => setPickProduct(false)} onSelect={addProduct} gst={gst} />
      <ScannerModal
        open={scanning}
        onClose={() => setScanning(false)}
        continuous
        title="Scan items"
        onCode={async (code) => {
          try {
            const p = await productsApi.byCode(code);
            addProduct(p);
            return { ok: true, message: `Added ${p.name}` };
          } catch (e) {
            return { ok: false, message: e instanceof ApiError && e.status === 404 ? `No product with code "${code}"` : errorMessage(e) };
          }
        }}
      />
    </Screen>
  );
}
