import { MANUAL_STOCK_OPERATIONS, stockAdjustmentRequest } from '@wholesaleos/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { inventoryApi, productsApi } from '../lib/api/endpoints';
import { haptic } from '../lib/haptics';
import { useIdempotencyKey } from '../lib/hooks/use-idempotency-key';
import { OPERATION_LABELS } from '../lib/labels';
import { Banner, Button, Chips, ErrorBanner, Field, Input, Sheet } from './ui';

/** Bottom sheet to add, remove or correct stock. Quantity is sent in the unit chosen, the server converts. */
export function StockAdjustSheet({ productId, productName, open, onClose }: { productId: string; productName: string; open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  const pq = useQuery({ queryKey: ['product', productId], queryFn: () => productsApi.get(productId), enabled: open });
  const [operation, setOperation] = useState<(typeof MANUAL_STOCK_OPERATIONS)[number]>('STOCK_ADD');
  const [unitId, setUnitId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [reason, setReason] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const unit = unitId || pq.data?.baseUnitId || '';

  const m = useMutation({
    mutationFn: () => {
      const parsed = stockAdjustmentRequest.safeParse({ productId, unitId: unit, operation, quantity, reason: reason.trim() || undefined });
      if (!parsed.success) throw new Error(parsed.error.issues.map((i) => i.message).join('. '));
      return inventoryApi.adjust(parsed.data, idem.get());
    },
    onSuccess: () => {
      idem.settle();
      haptic.success();
      for (const k of ['stock', 'movements', 'dashboard']) void qc.invalidateQueries({ queryKey: [k] });
      setQuantity(''); setReason('');
      onClose();
    },
    onError: (e) => { idem.settle(e); setFormError(e instanceof Error && !('status' in e) ? e.message : null); },
  });

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={`Adjust stock: ${productName}`}
      footer={<><Button label="Cancel" flex onPress={onClose} /><Button label="Save" variant="primary" flex loading={m.isPending} onPress={() => { setFormError(null); m.mutate(); }} /></>}
    >
      <Field label="Type">
        <Chips value={operation} onChange={setOperation} options={MANUAL_STOCK_OPERATIONS.map((o) => ({ value: o, label: OPERATION_LABELS[o] }))} />
      </Field>
      {pq.data && pq.data.units.length > 1 ? (
        <Field label="Unit">
          <Chips value={unit} onChange={setUnitId} options={pq.data.units.map((u) => ({ value: u.unitId, label: `${u.unitCode}${!u.isBase ? ` (${Number(u.conversionFactor)})` : ''}` }))} />
        </Field>
      ) : null}
      <Field label="Quantity" required hint={operation === 'ADJUSTMENT' ? 'Use a minus sign to reduce, e.g. -5' : undefined}>
        <Input value={quantity} onChangeText={setQuantity} keyboardType="numbers-and-punctuation" numeric accessibilityLabel="Quantity" />
      </Field>
      <Field label="Reason"><Input value={reason} onChangeText={setReason} accessibilityLabel="Reason" /></Field>
      {formError ? <Banner tone="red">{formError}</Banner> : <ErrorBanner error={m.error} />}
    </Sheet>
  );
}
