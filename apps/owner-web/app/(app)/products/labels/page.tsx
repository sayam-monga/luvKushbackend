'use client';

import { useQueries } from '@tanstack/react-query';
import { Printer, X } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { ProductPicker } from '@/components/pickers';
import { Alert, Button, Card, CardHeader, cn, EmptyState, Input, Loading, PageHeader, table } from '@/components/ui';
import { productsApi } from '@/lib/api/endpoints';
import type { Product } from '@/lib/api/types';
import { labelCode, qrPath } from '@/lib/qr';

type Size = 'small' | 'medium';
type Layout = 'roll' | 'sheet';

const SIZES: Record<Size, { w: number; h: number; label: string; hint: string }> = {
  small: { w: 25, h: 25, label: 'Small 25 × 25 mm', hint: 'QR and SKU' },
  medium: { w: 50, h: 25, label: 'Medium 50 × 25 mm', hint: 'QR, SKU and name' },
};
// One roll of labels rarely exceeds a few hundred; caps a typo like 5000 from freezing the browser
const MAX_COPIES = 500;
// The on-screen preview stops here; printing still includes every label
const PREVIEW_LIMIT = 48;
// Largest screen preview magnification: 25 mm is under 100 px at 1x, too small to judge.
// The preview shrinks below this when needed so an A4 row always fits the card.
const MAX_PREVIEW_ZOOM = 2;
// CSS reference pixel density: 96 px per inch / 25.4 mm per inch
const PX_PER_MM = 96 / 25.4;
// Space between labels in the preview and on the A4 sheet, and the sheet's page margin
const GAP_MM = 4;
const SHEET_MARGIN_MM = 10;

interface Row { product: Product; copies: string }

function QrSvg({ text, mm }: { text: string; mm: number }) {
  const { size, d } = useMemo(() => qrPath(text), [text]);
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      width={`${mm}mm`}
      height={`${mm}mm`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={`QR code ${text}`}
      data-qr={text}
      style={{ display: 'block', flexShrink: 0 }}
    >
      <rect width={size} height={size} fill="#fff" />
      <path d={d} fill="#000" />
    </svg>
  );
}

function Label({ product, size, cutGuide }: { product: Product; size: Size; cutGuide?: boolean }) {
  const code = labelCode(product);
  const { w, h } = SIZES[size];
  // 1.5 mm padding is the QR quiet zone; the label edge is white beyond it
  const pad = 1.5;
  const base = {
    width: `${w}mm`, height: `${h}mm`, padding: `${pad}mm`, boxSizing: 'border-box' as const,
    background: '#fff', color: '#000', overflow: 'hidden', breakInside: 'avoid' as const,
    outline: cutGuide ? '0.2mm dashed #a1a1aa' : undefined,
  };
  if (size === 'small') {
    return (
      <div className="label" style={{ ...base, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'space-between' }}>
        <QrSvg text={code} mm={17.5} />
        <div style={{ fontFamily: 'var(--font-mono)', fontSize: '2.4mm', fontWeight: 600, lineHeight: 1, whiteSpace: 'nowrap', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {product.sku}
        </div>
      </div>
    );
  }
  return (
    <div className="label" style={{ ...base, display: 'flex', gap: '2mm', alignItems: 'center' }}>
      <QrSvg text={code} mm={h - pad * 2} />
      <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: '1mm' }}>
        <div style={{ fontFamily: 'var(--font-mono)', fontSize: '3mm', fontWeight: 700, lineHeight: 1.1, wordBreak: 'break-all' }}>{product.sku}</div>
        <div style={{ fontSize: '2.6mm', lineHeight: 1.2, display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{product.name}</div>
        {code !== product.sku && <div style={{ fontFamily: 'var(--font-mono)', fontSize: '2mm', lineHeight: 1, color: '#3f3f46' }}>{code}</div>}
      </div>
    </div>
  );
}

/** Zoomed preview that always fits its card: a whole A4 row in sheet mode, at least two labels per row on a roll. */
function Preview({ labels, size, layout }: { labels: Product[]; size: Size; layout: Layout }) {
  const ref = useRef<HTMLDivElement>(null);
  const [avail, setAvail] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setAvail(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const { w } = SIZES[size];
  const contentMm = layout === 'sheet' ? 4 * w + 3 * GAP_MM + 2 * SHEET_MARGIN_MM : 2 * w + GAP_MM;
  const zoom = avail ? Math.min(MAX_PREVIEW_ZOOM, avail / (contentMm * PX_PER_MM)) : 1;
  return (
    <div ref={ref} className="overflow-hidden bg-zinc-100 p-6">
      <div
        data-testid="label-preview"
        style={{
          zoom,
          display: 'flex',
          flexWrap: 'wrap',
          gap: `${GAP_MM}mm`,
          ...(layout === 'sheet'
            ? { background: '#fff', padding: `${SHEET_MARGIN_MM}mm`, width: `${contentMm}mm`, boxSizing: 'border-box' as const }
            : {}),
        }}
      >
        {labels.slice(0, PREVIEW_LIMIT).map((p, n) => (
          <div key={n} style={{ boxShadow: layout === 'roll' ? '0 0 0 0.25mm #d4d4d8' : undefined }}>
            <Label product={p} size={size} cutGuide={layout === 'sheet'} />
          </div>
        ))}
      </div>
    </div>
  );
}

function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; hint?: string }[]; label: string }) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-[13px] font-medium text-zinc-700">{label}</legend>
      <div className="grid gap-2">
        {options.map((o) => (
          <label
            key={o.value}
            className={cn(
              'flex cursor-pointer items-start gap-2.5 rounded-md border px-3 py-2 text-[13px]',
              value === o.value ? 'border-zinc-900' : 'border-zinc-200 hover:border-zinc-300',
            )}
          >
            <input type="radio" className="mt-0.5 accent-brand-600" checked={value === o.value} onChange={() => onChange(o.value)} />
            <span>
              <span className="block font-medium text-zinc-900">{o.label}</span>
              {o.hint && <span className="block text-[12px] text-zinc-500">{o.hint}</span>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function LabelsPage() {
  const params = useSearchParams();
  const ids = useMemo(() => (params.get('ids') ?? '').split(',').filter(Boolean), [params]);
  const [rows, setRows] = useState<Row[]>([]);
  const [size, setSize] = useState<Size>('medium');
  const [layout, setLayout] = useState<Layout>('roll');
  const [seeded, setSeeded] = useState(false);

  const initial = useQueries({ queries: ids.map((id) => ({ queryKey: ['product', id], queryFn: () => productsApi.get(id) })) });
  const initialLoading = initial.some((q) => q.isLoading);
  useEffect(() => {
    if (seeded || initialLoading) return;
    setRows(initial.flatMap((q) => (q.data ? [{ product: q.data, copies: '1' }] : [])));
    setSeeded(true);
  }, [seeded, initialLoading, initial]);

  const add = (p: Product) => setRows((rs) => (rs.some((r) => r.product.id === p.id) ? rs : [...rs, { product: p, copies: '1' }]));
  const copiesOf = (r: Row) => Math.min(MAX_COPIES, Math.max(0, Math.floor(Number(r.copies) || 0)));
  const labels = rows.flatMap((r) => Array.from({ length: copiesOf(r) }, () => r.product));
  const { w, h } = SIZES[size];

  // Exact page size for label printers; A4 with a 4-column grid for office printers.
  // Later @page rules win, so this overrides the app's default A4 bill page.
  const pageCss = layout === 'roll'
    ? `@page { size: ${w}mm ${h}mm; margin: 0; } .label-roll .label { break-after: page; } .label-roll .label:last-child { break-after: auto; }`
    : `@page { size: A4; margin: ${SHEET_MARGIN_MM}mm; }`;

  return (
    <div>
      <style>{`@media print { ${pageCss} }`}</style>
      <PageHeader
        title="QR labels"
        subtitle="Stick one label on every package. Scanning it in the worker app counts one package."
        back={{ href: '/products', label: 'Products' }}
        actions={
          <Button variant="primary" disabled={!labels.length} onClick={() => window.print()}>
            <Printer className="h-4 w-4" strokeWidth={1.75} aria-hidden />
            Print {labels.length ? `${labels.length} label${labels.length === 1 ? '' : 's'}` : 'labels'}
          </Button>
        }
      />

      <div className="no-print grid gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-4">
          <Card>
            <CardHeader title="Products" />
            <div className="border-b border-zinc-200 p-3">
              <div className="max-w-md"><ProductPicker value={null} onSelect={add} /></div>
            </div>
            {initialLoading && !seeded ? <Loading /> : !rows.length ? (
              <EmptyState title="Search for a product above to add its labels." />
            ) : (
              <div className={table.wrap}>
                <table className={table.table}>
                  <thead className={table.thead}>
                    <tr>
                      <th className={table.th}>Product</th>
                      <th className={table.th}>QR contains</th>
                      <th className={table.thNum}>Copies</th>
                      <th className="w-10" />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, i) => (
                      <tr key={r.product.id} className={table.tr}>
                        <td className={table.td}>
                          <div className="font-medium text-zinc-900">{r.product.name}</div>
                          <div className="font-mono text-[12px] text-zinc-500">{r.product.sku}</div>
                        </td>
                        <td className={table.td}>
                          <span className="font-mono text-[12px] text-zinc-700">{labelCode(r.product)}</span>
                          <span className="ml-1.5 text-[12px] text-zinc-500">{r.product.barcodes.length ? 'barcode' : 'SKU'}</span>
                        </td>
                        <td className={`${table.td} w-28`}>
                          <Input
                            inputMode="numeric"
                            aria-label={`Copies of ${r.product.name}`}
                            className="text-right tabular-nums"
                            value={r.copies}
                            aria-invalid={Number(r.copies) > MAX_COPIES}
                            onChange={(e) => setRows((rs) => rs.map((x, n) => (n === i ? { ...x, copies: e.target.value.replace(/\D/g, '') } : x)))}
                          />
                        </td>
                        <td className="w-10 pr-2 text-right">
                          <button type="button" onClick={() => setRows((rs) => rs.filter((_, n) => n !== i))} className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700" aria-label={`Remove ${r.product.name}`}>
                            <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card>
            <CardHeader
              title="Preview"
              actions={labels.length > PREVIEW_LIMIT ? <span className="text-[12px] text-zinc-500">First {PREVIEW_LIMIT} of {labels.length}</span> : undefined}
            />
            {!labels.length ? <EmptyState title="Labels appear here as you add products." /> : (
              <Preview labels={labels} size={size} layout={layout} />
            )}
          </Card>
        </div>

        <Card className="h-fit">
          <CardHeader title="Print settings" />
          <div className="space-y-5 p-4">
            <Segmented<Size>
              label="Label size"
              value={size}
              onChange={setSize}
              options={(Object.keys(SIZES) as Size[]).map((s) => ({ value: s, label: SIZES[s].label, hint: SIZES[s].hint }))}
            />
            <Segmented<Layout>
              label="Printer"
              value={layout}
              onChange={setLayout}
              options={[
                { value: 'roll', label: 'Label printer', hint: `One label per page, ${w} × ${h} mm` },
                { value: 'sheet', label: 'A4 sheet', hint: '4 columns with cut lines' },
              ]}
            />
            <Alert>
              {layout === 'roll'
                ? `In the print dialog, pick your ${w} × ${h} mm label as the paper size, margins None, scale 100%.`
                : 'In the print dialog, pick A4 paper and scale 100%.'}
            </Alert>
          </div>
        </Card>
      </div>

      {/* What actually prints. Kept separate from the zoomed preview so sizes stay exact in mm. */}
      <div className={cn('print-only', layout === 'roll' ? 'label-roll' : 'label-sheet')}>
        {layout === 'roll' ? (
          labels.map((p, n) => <Label key={n} product={p} size={size} />)
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(4, ${w}mm)`, gap: `${GAP_MM}mm`, justifyContent: 'start' }}>
            {labels.map((p, n) => <Label key={n} product={p} size={size} cutGuide />)}
          </div>
        )}
      </div>
    </div>
  );
}

export default function ProductLabelsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <LabelsPage />
    </Suspense>
  );
}
