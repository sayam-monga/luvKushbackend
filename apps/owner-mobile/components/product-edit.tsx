import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { productsApi } from '../lib/api/endpoints';
import { ApiError } from '../lib/api/errors';
import type { Product } from '../lib/api/types';
import { useFeatures } from '../lib/auth';
import { haptic } from '../lib/haptics';
import { Banner, Button, Chips, ErrorBanner, Field, Input, Sheet } from './ui';

export const GST_RATES = ['0', '5', '12', '18', '28'];

/** Edit name, low-stock alert and (with GST on) HSN and rate. Units and barcodes are managed on the web app. */
export function EditProductSheet({ p, open, onClose }: { p: Product; open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const { gst } = useFeatures();
  const [name, setName] = useState(p.name);
  const [hsn, setHsn] = useState(p.hsnCode ?? '');
  const [taxRate, setTaxRate] = useState(String(Number(p.taxRate)));
  const [low, setLow] = useState(p.lowStockThreshold ? String(Number(p.lowStockThreshold)) : '');
  const m = useMutation({
    mutationFn: () => productsApi.update(p.id, {
      version: p.version, name: name.trim(), lowStockThreshold: low.trim() || null,
      ...(gst ? { hsnCode: hsn.trim() || null, taxRate } : {}),
    }),
    onSuccess: (np) => { haptic.success(); qc.setQueryData(['product', p.id], np); void qc.invalidateQueries({ queryKey: ['products'] }); void qc.invalidateQueries({ queryKey: ['stock'] }); onClose(); },
  });
  const stale = m.error instanceof ApiError && m.error.code === 'STALE_VERSION';
  return (
    <Sheet open={open} onClose={onClose} title="Edit product"
      footer={<><Button label="Cancel" flex onPress={onClose} /><Button label="Save" variant="primary" flex loading={m.isPending} onPress={() => m.mutate()} /></>}>
      <Field label="Name"><Input value={name} onChangeText={setName} accessibilityLabel="Name" /></Field>
      {gst && <Field label="HSN code"><Input value={hsn} onChangeText={setHsn} keyboardType="number-pad" accessibilityLabel="HSN code" /></Field>}
      {gst && <Field label="GST rate"><Chips value={taxRate} onChange={setTaxRate} options={GST_RATES.map((r) => ({ value: r, label: `${r}%` }))} /></Field>}
      <Field label="Low stock alert at (base units)"><Input value={low} onChangeText={setLow} keyboardType="decimal-pad" numeric accessibilityLabel="Low stock alert" /></Field>
      {stale ? <Banner tone="amber">Someone else changed this product. Close this and pull down to reload, then try again.</Banner> : <ErrorBanner error={m.error} />}
    </Sheet>
  );
}
