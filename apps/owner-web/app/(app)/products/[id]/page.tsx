'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { MovementsTable } from '@/components/movements-table';
import { StockAdjustDialog } from '@/components/stock-adjust';
import { Alert, Badge, Button, Card, CardHeader, ErrorAlert, ErrorState, Field, Input, LinkButton, Loading, PageHeader, Select, table } from '@/components/ui';
import { ApiError } from '@/lib/api/client';
import { inventoryApi, productsApi } from '@/lib/api/endpoints';
import type { Product } from '@/lib/api/types';
import { useAuth, useFeatures } from '@/lib/auth';
import { amount, qty } from '@/lib/format';

function EditBasics({ p, onDone }: { p: Product; onDone: () => void }) {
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
    onSuccess: (np) => { qc.setQueryData(['product', p.id], np); qc.invalidateQueries({ queryKey: ['products'] }); onDone(); },
  });
  const stale = m.error instanceof ApiError && m.error.code === 'STALE_VERSION';
  return (
    <form className="grid gap-4 p-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
      <Field label="Name" className="sm:col-span-2"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
      {gst && <Field label="HSN code"><Input value={hsn} onChange={(e) => setHsn(e.target.value)} /></Field>}
      {gst && <Field label="GST rate"><Select value={taxRate} onChange={(e) => setTaxRate(e.target.value)}>{['0', '5', '12', '18', '28'].map((r) => <option key={r} value={r}>{r}%</option>)}</Select></Field>}
      <Field label="Low stock alert at (base units)"><Input value={low} onChange={(e) => setLow(e.target.value)} className="text-right tabular-nums" /></Field>
      <div className="sm:col-span-2">
        {stale ? (
          <Alert tone="warning">Someone else changed this product. <button type="button" className="underline" onClick={() => { qc.invalidateQueries({ queryKey: ['product', p.id] }); onDone(); }}>Reload</button></Alert>
        ) : <ErrorAlert error={m.error} />}
      </div>
      <div className="flex justify-end gap-2 sm:col-span-2">
        <Button onClick={onDone}>Cancel</Button>
        <Button type="submit" variant="primary" loading={m.isPending}>Save</Button>
      </div>
    </form>
  );
}

export default function ProductDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const { gst } = useFeatures();
  const [editing, setEditing] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const q = useQuery({ queryKey: ['product', id], queryFn: () => productsApi.get(id) });
  const sq = useQuery({
    queryKey: ['stock', 'product', id, q.data?.sku],
    queryFn: () => inventoryApi.stock({ search: q.data!.sku, pageSize: 10 }),
    enabled: !!q.data && can('inventory.read'),
  });
  if (q.isLoading) return <Loading />;
  if (q.isError) return <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card>;
  const p = q.data!;
  const stock = sq.data?.items.find((r) => r.productId === p.id);

  return (
    <div>
      <PageHeader
        back={{ href: '/products', label: 'Products' }}
        title={<span className="flex items-center gap-2">{p.name}{!p.isActive && <Badge>Inactive</Badge>}</span>}
        subtitle={<span className="font-mono">{p.sku}</span>}
        actions={
          <>
            <LinkButton href={`/products/labels?ids=${p.id}`}>Print labels</LinkButton>
            {can('product.update') && !editing && <Button onClick={() => setEditing(true)}>Edit</Button>}
            {can('inventory.adjust') && <Button variant="primary" onClick={() => setAdjusting(true)}>Adjust stock</Button>}
          </>
        }
      />
      <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-4">
          <Card>
            <CardHeader title="Details" />
            {editing ? <EditBasics p={p} onDone={() => setEditing(false)} /> : (
              <dl className="grid grid-cols-2 gap-x-6 gap-y-3 p-4 text-sm sm:grid-cols-3">
                <div><dt className="text-xs text-zinc-500">Category</dt><dd>{p.category?.name ?? 'None'}</dd></div>
                <div><dt className="text-xs text-zinc-500">Brand</dt><dd>{p.brand?.name ?? 'None'}</dd></div>
                {gst && <div><dt className="text-xs text-zinc-500">HSN</dt><dd>{p.hsnCode ?? 'Not set'}</dd></div>}
                {gst && <div><dt className="text-xs text-zinc-500">GST</dt><dd className="tabular-nums">{Number(p.taxRate)}%</dd></div>}
                <div><dt className="text-xs text-zinc-500">Low stock alert</dt><dd className="tabular-nums">{p.lowStockThreshold ? qty(p.lowStockThreshold) : 'Off'}</dd></div>
                <div><dt className="text-xs text-zinc-500">Barcodes</dt><dd className="font-mono text-xs">{p.barcodes.join(', ') || 'None'}</dd></div>
                {p.description && <div className="col-span-full"><dt className="text-xs text-zinc-500">Description</dt><dd>{p.description}</dd></div>}
              </dl>
            )}
          </Card>
          <Card>
            <CardHeader title={can('pricing.read') ? 'Units and prices' : 'Units'} />
            <table className={table.table}>
              <thead className={table.thead}><tr><th className={table.th}>Unit</th><th className={table.thNum}>Base units</th>{can('pricing.read') && <th className={table.thNum}>Price (₹)</th>}</tr></thead>
              <tbody>
                {p.units.map((u) => (
                  <tr key={u.unitId} className={table.tr}>
                    <td className={table.td}>{u.unitCode}{u.isBase && <span className="ml-2 text-xs text-zinc-500">base</span>}</td>
                    <td className={table.tdNum}>{qty(u.conversionFactor)}</td>
                    {can('pricing.read') && <td className={table.tdNum}>{amount(u.sellingPrice)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          {can('inventory.read') && (
            <Card>
              <CardHeader title="Stock movements" />
              <MovementsTable productId={p.id} />
            </Card>
          )}
        </div>
        {can('inventory.read') && (
          <Card className="h-fit">
            <CardHeader title="Stock" />
            {sq.isLoading ? <Loading /> : stock ? (
              <dl className="space-y-2 p-4 text-sm">
                <div className="flex justify-between"><dt className="text-zinc-500">In warehouse</dt><dd className="tabular-nums font-semibold">{qty(stock.physicalQty)} {stock.baseUnit}</dd></div>
                <div className="flex justify-between"><dt className="text-zinc-500">Reserved</dt><dd className="tabular-nums">{qty(stock.reservedQty)}</dd></div>
                <div className="flex justify-between"><dt className="text-zinc-500">Available</dt><dd className="tabular-nums">{qty(stock.availableQty)}</dd></div>
                {stock.isLowStock && <div className="text-xs text-red-700">Below the low stock level</div>}
              </dl>
            ) : <p className="p-4 text-sm text-zinc-500">No stock recorded.</p>}
          </Card>
        )}
      </div>
      <StockAdjustDialog productId={p.id} productName={p.name} open={adjusting} onClose={() => setAdjusting(false)} />
    </div>
  );
}
