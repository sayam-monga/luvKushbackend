'use client';

import { MANUAL_STOCK_OPERATIONS, stockAdjustmentRequest } from '@wholesaleos/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { productsApi, inventoryApi } from '@/lib/api/endpoints';
import { useIdempotencyKey } from '@/lib/use-idempotency-key';
import { Alert, Button, Dialog, ErrorAlert, Field, Input, Select, Textarea } from './ui';

export const OPERATION_LABELS: Record<string, string> = {
  OPENING: 'Opening stock',
  STOCK_ADD: 'Add stock',
  ADJUSTMENT: 'Correction (+/-)',
  DAMAGE: 'Damaged',
  LOSS: 'Lost / missing',
  PURCHASE_RECEIPT: 'Purchase received',
  SALES_DISPATCH: 'Sold',
  SALES_RETURN: 'Sales return',
  PURCHASE_RETURN: 'Purchase return',
  TRANSFER_IN: 'Transfer in',
  TRANSFER_OUT: 'Transfer out',
};

export function StockAdjustDialog({ productId, productName, open, onClose }: { productId: string; productName: string; open: boolean; onClose: () => void }) {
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
      for (const k of ['stock', 'movements', 'dashboard']) qc.invalidateQueries({ queryKey: [k] });
      setQuantity(''); setReason('');
      onClose();
    },
    onError: (e) => { idem.settle(e); setFormError(e instanceof Error && !('status' in e) ? e.message : null); },
  });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Adjust stock: ${productName}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={m.isPending} onClick={() => { setFormError(null); m.mutate(); }}>Save</Button></>}
    >
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Type">
            <Select value={operation} onChange={(e) => setOperation(e.target.value as typeof operation)}>
              {MANUAL_STOCK_OPERATIONS.map((o) => <option key={o} value={o}>{OPERATION_LABELS[o]}</option>)}
            </Select>
          </Field>
          <Field label="Unit">
            <Select value={unit} onChange={(e) => setUnitId(e.target.value)}>
              {pq.data?.units.map((u) => <option key={u.unitId} value={u.unitId}>{u.unitCode}{!u.isBase ? ` (${Number(u.conversionFactor)})` : ''}</option>)}
            </Select>
          </Field>
        </div>
        <Field label="Quantity" required hint={operation === 'ADJUSTMENT' ? 'Use a minus sign to reduce, e.g. -5' : undefined}>
          <Input value={quantity} onChange={(e) => setQuantity(e.target.value)} inputMode="decimal" className="text-right tabular-nums" />
        </Field>
        <Field label="Reason"><Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        {formError ? <Alert tone="error">{formError}</Alert> : <ErrorAlert error={m.error} />}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
