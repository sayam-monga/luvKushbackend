'use client';

import type { QrStatus, QrView } from '@wholesaleos/contracts';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ProductPicker } from '@/components/pickers';
import { StickerStatus, STICKER_STATUS_LABEL } from '@/components/sticker-status';
import {
  Alert, Button, Card, EmptyState, ErrorState, Field, Input, LinkButton, Loading, PageHeader, Pagination, Select, Tabs, table, Textarea,
} from '@/components/ui';
import { qrApi } from '@/lib/api/endpoints';
import type { Product } from '@/lib/api/types';
import { useAuth } from '@/lib/auth';
import { dateTime, qty } from '@/lib/format';
import { qrErrorText } from '@/lib/qr-errors';
import { useDebounce } from '@/lib/use-debounce';

// 50 rows per page, the same density as the stock sheet
const PAGE_SIZE = 50;

// ───────────── labelling (reconciliation) ─────────────

function Labelling() {
  const [search, setSearch] = useState('');
  const [only, setOnly] = useState(false);
  const s = useDebounce(search.trim());
  const q = useQuery({
    queryKey: ['qr', 'recon', s, only],
    queryFn: () => qrApi.reconciliation({ search: s || undefined, onlyUnstickered: only || undefined }),
    placeholderData: keepPreviousData,
  });
  const toLabel = (q.data ?? []).reduce((n, r) => n + (Number(r.unstickered) > 0 ? 1 : 0), 0);
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3 border-b border-zinc-200 p-3">
        <Input placeholder="Search by product or SKU" value={search} onChange={(e) => setSearch(e.target.value)} className="max-w-sm" aria-label="Search products" />
        <label className="flex items-center gap-2 text-[13px] text-zinc-700">
          <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={only} onChange={(e) => setOnly(e.target.checked)} />
          Only unlabelled
        </label>
        {q.data && <span className="ml-auto text-[12px] tabular-nums text-zinc-500">{toLabel} product{toLabel === 1 ? '' : 's'} still to label</span>}
      </div>
      {q.isLoading ? <Loading /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data!.length ? (
        <EmptyState title={only ? 'Every product in stock is labelled.' : s ? 'No products match.' : 'No stock recorded yet.'} />
      ) : (
        <div className={table.wrap}>
          <table className={table.table}>
            <thead className={table.thead}>
              <tr>
                <th className={table.th}>Product</th>
                <th className={table.thNum}>In stock</th>
                <th className={table.thNum}>Labelled</th>
                <th className={table.thNum}>In open orders</th>
                <th className={table.thNum}>Still to label</th>
                <th className={table.th}>Unit</th>
                <th className={table.th}><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {q.data!.map((r) => {
                const todo = Number(r.unstickered);
                return (
                  <tr key={r.productId} className={table.tr} data-testid="recon-row">
                    <td className={table.td}>
                      <Link href={`/products/${r.productId}`} className="font-medium text-zinc-900 hover:underline">{r.productName}</Link>
                      <div className="font-mono text-xs text-zinc-500">{r.sku}</div>
                    </td>
                    <td className={table.tdNum}>{qty(r.physical)}</td>
                    <td className={table.tdNum}>{qty(r.stickered)}</td>
                    <td className={`${table.tdNum} text-zinc-500`}>{Number(r.inOpenOrders) ? qty(r.inOpenOrders) : ''}</td>
                    <td className={`${table.tdNum} font-medium ${todo > 0 ? 'text-amber-800' : 'text-zinc-500'}`}>{todo > 0 ? qty(r.unstickered) : 'Done'}</td>
                    <td className={`${table.td} text-zinc-600`}>{r.baseUnit}</td>
                    <td className={`${table.td} text-right`}>
                      {todo > 0 && <Link href={`/stock/receive?product=${r.productId}&mode=TAG_EXISTING`} className="text-[13px] text-brand-700 hover:underline">Label</Link>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

// ───────────── sticker detail ─────────────

function Detail({ code, onClose }: { code: string; onClose: () => void }) {
  const qc = useQueryClient();
  const { can } = useAuth();
  const q = useQuery({ queryKey: ['qr', 'one', code], queryFn: () => qrApi.get(code) });
  const [action, setAction] = useState<'adjust' | 'void' | null>(null);
  const [newQty, setNewQty] = useState('');
  const [reason, setReason] = useState('');
  const [replace, setReplace] = useState('');
  useEffect(() => { setAction(null); setNewQty(''); setReason(''); setReplace(''); }, [code]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const done = (v: QrView) => {
    qc.setQueryData(['qr', 'one', code], v);
    for (const k of ['qr', 'stock', 'dashboard']) qc.invalidateQueries({ queryKey: [k] });
    setAction(null); setReason(''); setNewQty(''); setReplace('');
  };
  const adjust = useMutation({ mutationFn: () => qrApi.adjust(code, { quantity: newQty.trim(), reason: reason.trim() }), onSuccess: done });
  const voidIt = useMutation({
    mutationFn: () => qrApi.void(code, { reason: reason.trim(), replaceWithCode: replace.trim().toUpperCase() || undefined }),
    onSuccess: done,
  });

  const v = q.data;
  const bound = v && (v.status === 'ACTIVE' || v.status === 'EMPTY');
  const unit = v?.baseUnit ?? '';
  const delta = bound && newQty.trim() !== '' && Number.isFinite(Number(newQty)) ? Number(newQty) - Number(v!.remainingQty) : null;
  const reasonOk = reason.trim().length >= 2;

  return (
    <div className="no-print fixed inset-0 z-40 flex justify-end bg-zinc-900/20" onMouseDown={onClose}>
      <aside
        role="dialog"
        aria-label={`Sticker ${code}`}
        className="flex h-full w-full max-w-md flex-col border-l border-zinc-200 bg-white shadow-pop"
        onMouseDown={(e) => e.stopPropagation()}
        data-testid="sticker-panel"
      >
        <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-3">
          <h2 className="font-mono text-[15px] font-semibold text-zinc-900">{code}</h2>
          <button type="button" onClick={onClose} className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700" aria-label="Close">
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {q.isLoading ? <Loading /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : v && (
            <>
              <dl className="space-y-2.5 text-[13px]">
                <DRow label="Status"><StickerStatus status={v.status} /></DRow>
                {v.productName && (
                  <DRow label="Product">
                    {v.productId ? <Link href={`/products/${v.productId}`} className="font-medium hover:underline">{v.productName}</Link> : v.productName}
                    <div className="font-mono text-[12px] text-zinc-500">{v.sku}</div>
                  </DRow>
                )}
                {bound && (
                  <>
                    <DRow label="In the box"><span className="tabular-nums font-medium text-zinc-900">{qty(v.remainingQty)}</span> {unit} <span className="text-zinc-500">of {qty(v.initialQty)} when labelled</span></DRow>
                    <DRow label="Labelled">{dateTime(v.boundAt)}{v.boundByName ? ` by ${v.boundByName}` : ''}</DRow>
                    <DRow label="How">{v.bindMode === 'TAG_EXISTING' ? 'Existing stock labelled (no stock change)' : 'New stock received'}</DRow>
                  </>
                )}
                {v.status === 'VOID' && (
                  <>
                    <DRow label="Reason">{v.voidReason ?? 'No reason given'}</DRow>
                    {v.replacedBy && <DRow label="Replaced by"><span className="font-mono">{v.replacedBy}</span></DRow>}
                  </>
                )}
                {v.status === 'BLANK' && <p className="text-zinc-500">Not on a box yet. Receive or label stock to link it to a product.</p>}
              </dl>

              {action === null && (v.status !== 'VOID') && (
                <div className="flex flex-wrap gap-2 border-t border-zinc-200 pt-4">
                  {bound && can('inventory.adjust') && <Button onClick={() => { setAction('adjust'); setNewQty(v.remainingQty.replace(/\.0+$/, '')); }}>Correct quantity</Button>}
                  {can('inventory.add') && <Button variant="danger" onClick={() => setAction('void')}>Void sticker</Button>}
                </div>
              )}

              {action === 'adjust' && bound && (
                <form className="space-y-3 border-t border-zinc-200 pt-4" onSubmit={(e) => { e.preventDefault(); if (reasonOk && delta !== null && newQty.trim()) adjust.mutate(); }}>
                  <h3 className="text-[13px] font-semibold text-zinc-900">Correct quantity</h3>
                  {adjust.error != null && <Alert tone="error">{qrErrorText(adjust.error, unit)}</Alert>}
                  <Field label={`Counted in the box (${unit})`} htmlFor="adj-qty">
                    <Input id="adj-qty" inputMode="decimal" className="tabular-nums" value={newQty} onChange={(e) => setNewQty(e.target.value.replace(/[^\d.]/g, ''))} autoFocus />
                  </Field>
                  {delta !== null && (
                    <p className="text-[13px] text-zinc-700" data-testid="adjust-effect">
                      {delta === 0 ? 'No change to stock.' : `Stock ${delta > 0 ? 'rises' : 'falls'} by ${qty(String(Math.abs(delta)))} ${unit}.`}
                    </p>
                  )}
                  <Field label="Reason" htmlFor="adj-reason" hint="Recorded with the stock adjustment.">
                    <Textarea id="adj-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
                  </Field>
                  <div className="flex gap-2">
                    <Button type="submit" variant="primary" loading={adjust.isPending} disabled={!reasonOk || delta === null}>Save correction</Button>
                    <Button onClick={() => { setAction(null); adjust.reset(); }}>Back</Button>
                  </div>
                </form>
              )}

              {action === 'void' && (
                <form className="space-y-3 border-t border-zinc-200 pt-4" onSubmit={(e) => { e.preventDefault(); if (reasonOk) voidIt.mutate(); }}>
                  <h3 className="text-[13px] font-semibold text-zinc-900">Void sticker</h3>
                  {voidIt.error != null && <Alert tone="error">{qrErrorText(voidIt.error, unit)}</Alert>}
                  <Field label="Reason" htmlFor="void-reason">
                    <Textarea id="void-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Sticker torn" autoFocus />
                  </Field>
                  {bound && (
                    <Field label="Replacement sticker (optional)" htmlFor="void-replace" hint={`Scan or type a blank sticker. The ${qty(v.remainingQty)} ${unit} in this box move to it.`}>
                      <Input id="void-replace" className="font-mono" value={replace} onChange={(e) => setReplace(e.target.value)} placeholder="WQ-000000-XXXXXX" autoComplete="off" />
                    </Field>
                  )}
                  {bound && !replace.trim() && <Alert tone="warning">Without a replacement the {qty(v.remainingQty)} {unit} in this box have no sticker.</Alert>}
                  <div className="flex gap-2">
                    <Button type="submit" variant="danger" loading={voidIt.isPending} disabled={!reasonOk}>Void sticker</Button>
                    <Button onClick={() => { setAction(null); voidIt.reset(); }}>Back</Button>
                  </div>
                </form>
              )}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}

function DRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[96px_1fr] gap-2">
      <dt className="text-zinc-500">{label}</dt>
      <dd className="min-w-0 text-zinc-900">{children}</dd>
    </div>
  );
}

// ───────────── all stickers ─────────────

function AllStickers() {
  const [status, setStatus] = useState<QrStatus | ''>('');
  const [product, setProduct] = useState<Product | null>(null);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const s = useDebounce(search.trim());
  const q = useQuery({
    queryKey: ['qr', 'list', status, product?.id ?? null, s, page],
    queryFn: () => qrApi.list({ status: status || undefined, productId: product?.id, search: s || undefined, page, pageSize: PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3 border-b border-zinc-200 p-3">
        <div className="w-64">
          <Input placeholder="Search by code, e.g. WQ-000123" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} className="font-mono" aria-label="Search by code" />
        </div>
        <div className="w-40">
        <Select value={status} onChange={(e) => { setStatus(e.target.value as QrStatus | ''); setPage(1); }} aria-label="Status">
          <option value="">All statuses</option>
          {(['BLANK', 'ACTIVE', 'EMPTY', 'VOID'] as const).map((st) => <option key={st} value={st}>{STICKER_STATUS_LABEL[st]}</option>)}
        </Select>
        </div>
        <div className="w-64">
          {product ? (
            <div className="flex h-9 items-center justify-between gap-2 rounded-md border border-zinc-300 px-2.5 text-[13px]">
              <span className="truncate">{product.name}</span>
              <button type="button" onClick={() => { setProduct(null); setPage(1); }} className="rounded p-0.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700" aria-label="Clear product filter">
                <X className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </div>
          ) : <ProductPicker value={null} onSelect={(p) => { setProduct(p); setPage(1); }} />}
        </div>
      </div>
      {q.isLoading ? <Loading /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data!.items.length ? (
        <EmptyState title={s || status || product ? 'No stickers match.' : 'No stickers yet. Register a batch on the sticker sheets page.'} />
      ) : (
        <>
          <div className={table.wrap}>
            <table className={table.table}>
              <thead className={table.thead}>
                <tr>
                  <th className={table.th}>Code</th>
                  <th className={table.th}>Status</th>
                  <th className={table.th}>Product</th>
                  <th className={table.thNum}>Left / initial</th>
                  <th className={table.th}>Labelled by</th>
                </tr>
              </thead>
              <tbody>
                {q.data!.items.map((r) => (
                  <tr key={r.id} className={table.trLink} onClick={() => setOpen(r.code)} data-testid="sticker-row">
                    <td className={`${table.td} font-mono font-medium text-zinc-900`}>{r.code}</td>
                    <td className={table.td}><StickerStatus status={r.status} /></td>
                    <td className={table.td}>{r.productName ?? <span className="text-zinc-400">None</span>}</td>
                    <td className={table.tdNum}>{r.status === 'BLANK' || !r.productId ? '' : `${qty(r.remainingQty)} / ${qty(r.initialQty)} ${r.baseUnit ?? ''}`}</td>
                    <td className={`${table.td} text-zinc-600`}>{r.boundAt ? `${r.boundByName ?? ''} · ${dateTime(r.boundAt)}` : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={page} pageSize={PAGE_SIZE} total={q.data!.total} onPage={setPage} />
        </>
      )}
      {open && <Detail code={open} onClose={() => setOpen(null)} />}
    </Card>
  );
}

export default function StickersPage() {
  const [tab, setTab] = useState<'labelling' | 'all'>('labelling');
  const { can } = useAuth();
  return (
    <div>
      <PageHeader
        title="Box stickers"
        subtitle="Every box carries its own sticker. See what is labelled, what is not, and fix a box."
        actions={
          <>
            {can('product.read') && <LinkButton href="/products/qr-sheets">Print stickers</LinkButton>}
            {can('inventory.add') && <LinkButton href="/stock/receive" variant="primary">Receive or label stock</LinkButton>}
          </>
        }
      />
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'labelling', label: 'Labelling' }, { value: 'all', label: 'All stickers' }]} />
      {tab === 'labelling' ? <Labelling /> : <AllStickers />}
    </div>
  );
}
