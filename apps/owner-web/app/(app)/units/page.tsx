'use client';

import { createUnitRequest } from '@wholesaleos/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, Card, Dialog, EmptyState, ErrorAlert, ErrorState, Field, Input, Loading, PageHeader, table } from '@/components/ui';
import { productsApi } from '@/lib/api/endpoints';
import { useAuth } from '@/lib/auth';

// Common wholesale units offered as one-click suggestions when adding; anything can still be typed
const SUGGESTIONS: { code: string; name: string }[] = [
  { code: 'PCS', name: 'Piece' }, { code: 'BOX', name: 'Box' }, { code: 'CTN', name: 'Carton' }, { code: 'PKT', name: 'Packet' },
  { code: 'DZN', name: 'Dozen' }, { code: 'SET', name: 'Set' }, { code: 'PAIR', name: 'Pair' }, { code: 'ROLL', name: 'Roll' },
  { code: 'BAG', name: 'Bag' }, { code: 'KG', name: 'Kilogram' }, { code: 'GM', name: 'Gram' }, { code: 'MTR', name: 'Metre' },
  { code: 'FT', name: 'Foot' }, { code: 'LTR', name: 'Litre' }, { code: 'SHEET', name: 'Sheet' },
];

function AddUnitDialog({ open, onClose, existing }: { open: boolean; onClose: () => void; existing: Set<string> }) {
  const qc = useQueryClient();
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);

  const m = useMutation({
    mutationFn: () => {
      const parsed = createUnitRequest.safeParse({ code, name });
      if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'Check the details');
      if (existing.has(parsed.data.code)) throw new Error(`${parsed.data.code} already exists`);
      return productsApi.createUnit(parsed.data);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['units'] });
      setCode(''); setName(''); setFieldError(null);
      onClose();
    },
    onError: (e) => setFieldError(e instanceof Error && !('status' in e) ? e.message : null),
  });
  const submit = () => { setFieldError(null); m.mutate(); };
  const suggestions = SUGGESTIONS.filter((s) => !existing.has(s.code));

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Add unit"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={m.isPending} onClick={submit}>Add unit</Button></>}
    >
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <div className="grid grid-cols-[120px_1fr] gap-3">
          <Field label="Short code" required hint="e.g. BOX" htmlFor="unit-code">
            <Input id="unit-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={12} className="uppercase" />
          </Field>
          <Field label="Name" required hint="e.g. Box" htmlFor="unit-name">
            <Input id="unit-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={50} />
          </Field>
        </div>
        {suggestions.length > 0 && (
          <div>
            <div className="mb-1.5 text-[12px] text-zinc-500">Common units</div>
            <div className="flex flex-wrap gap-1.5">
              {suggestions.map((s) => (
                <button
                  key={s.code}
                  type="button"
                  onClick={() => { setCode(s.code); setName(s.name); }}
                  className="rounded-md border border-zinc-200 px-2 py-1 text-[12px] text-zinc-700 hover:bg-zinc-50"
                >
                  {s.name} ({s.code})
                </button>
              ))}
            </div>
          </div>
        )}
        {fieldError ? <p className="text-[13px] text-red-700">{fieldError}</p> : <ErrorAlert error={m.error} />}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

export default function UnitsPage() {
  const { can } = useAuth();
  const q = useQuery({ queryKey: ['units'], queryFn: productsApi.units });
  const [adding, setAdding] = useState(false);
  const canAdd = can('product.create');

  return (
    <div className="max-w-3xl">
      <PageHeader
        title="Units"
        subtitle="How products are counted and sold, such as pieces, boxes or kilograms."
        actions={canAdd && <Button variant="primary" onClick={() => setAdding(true)}>Add unit</Button>}
      />
      {q.isLoading ? <Loading /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : (
        <Card>
          {q.data!.length === 0 ? (
            <EmptyState title="No units yet." action={canAdd && <Button variant="primary" onClick={() => setAdding(true)}>Add unit</Button>} />
          ) : (
            <div className={table.wrap}>
              <table className={table.table}>
                <thead className={table.thead}>
                  <tr><th className={table.th} style={{ width: 140 }}>Code</th><th className={table.th}>Name</th></tr>
                </thead>
                <tbody>
                  {q.data!.map((u) => (
                    <tr key={u.id} className={table.tr}>
                      <td className={`${table.td} font-medium text-zinc-900`}>{u.code}</td>
                      <td className={table.td}>{u.name}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
      <p className="mt-3 text-[12px] text-zinc-500">
        A product picks its own units and how many of the smallest unit each holds (for example, 1 Box = 50 Pieces) when you add or edit the product.
      </p>
      {canAdd && <AddUnitDialog open={adding} onClose={() => setAdding(false)} existing={new Set(q.data?.map((u) => u.code))} />}
    </div>
  );
}
