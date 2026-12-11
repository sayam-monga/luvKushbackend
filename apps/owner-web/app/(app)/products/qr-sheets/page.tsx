'use client';

import { Printer, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ProductPicker } from '@/components/pickers';
import { Alert, Button, Card, CardHeader, cn, EmptyState, Field, Input, PageHeader } from '@/components/ui';
import type { Product } from '@/lib/api/types';
import { labelCode, qrPath } from '@/lib/qr';

// A4 in millimetres
const PAGE_W = 210;
const PAGE_H = 297;
// Home and office printers cannot print to the paper edge; 8 mm clears the unprintable band on common models
const MARGIN = 8;
// Quiet zone around each QR inside its cell. The QR standard asks for 4 modules; at 15 mm a module is about
// 0.6 mm, so 2 mm is about 3 to 4 modules and scanners still lock on reliably
const CELL_PAD = 2;
// Height reserved under the QR when the code is printed beneath it
const CAPTION_H = 3.2;
// Size limits in mm: below 10 mm phone and handheld scanners struggle; above 40 mm the grid is no longer "small QRs"
const MIN_SIZE = 10;
const MAX_SIZE = 40;
const DEFAULT_SIZE = 15;
// Each page holds up to a few hundred QRs, so 50 pages is a very large print job; stops a typo from freezing the tab
const MAX_PAGES = 50;
// Longest text a QR can hold at error correction M is about 2300 characters, but long text makes dense, unscannable
// small codes. Package codes are short; 120 keeps modules large enough at 15 mm
const MAX_TEXT = 120;
// CSS reference pixel density: 96 px per inch / 25.4 mm per inch
const PX_PER_MM = 96 / 25.4;

const SPRITE_ID = 'qr-sheet-symbol';

/** One QR defined once and reused by every cell, so a 50-page job is thousands of tiny references, not megabytes of paths. */
function QrSprite({ text }: { text: string }) {
  const { size, d } = useMemo(() => qrPath(text), [text]);
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden>
      <defs>
        <symbol id={SPRITE_ID} viewBox={`0 0 ${size} ${size}`}>
          <rect width={size} height={size} fill="#fff" />
          <path d={d} fill="#000" shapeRendering="crispEdges" />
        </symbol>
      </defs>
    </svg>
  );
}

function Cell({ mm, caption, w, h, guides }: { mm: number; caption: string; w: number; h: number; guides: boolean }) {
  return (
    <div
      style={{
        width: `${w}mm`, height: `${h}mm`, boxSizing: 'border-box', padding: `${CELL_PAD}mm`, background: '#fff', color: '#000',
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-start',
        outline: guides ? '0.15mm dashed #a1a1aa' : undefined, outlineOffset: '-0.075mm',
      }}
    >
      <svg width={`${mm}mm`} height={`${mm}mm`} data-qr-cell style={{ display: 'block', flexShrink: 0 }}><use href={`#${SPRITE_ID}`} /></svg>
      {caption && (
        <div style={{ fontFamily: 'var(--font-mono)', fontSize: '2.2mm', fontWeight: 600, lineHeight: 1, marginTop: '0.6mm', whiteSpace: 'nowrap', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {caption}
        </div>
      )}
    </div>
  );
}

function Sheet({ cols, rows, cellW, cellH, mm, caption, guides, scale }: {
  cols: number; rows: number; cellW: number; cellH: number; mm: number; caption: string; guides: boolean; scale?: number;
}) {
  const cells = Array.from({ length: cols * rows });
  return (
    <div
      className="qr-sheet-page"
      style={{
        width: `${PAGE_W}mm`, height: `${PAGE_H}mm`, boxSizing: 'border-box', padding: `${MARGIN}mm`, background: '#fff',
        zoom: scale,
      }}
    >
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${cols}, ${cellW}mm)`, gridAutoRows: `${cellH}mm`, justifyContent: 'center', alignContent: 'start' }}>
        {cells.map((_, n) => <Cell key={n} mm={mm} caption={caption} w={cellW} h={cellH} guides={guides} />)}
      </div>
    </div>
  );
}

function clampInt(v: string, min: number, max: number, fallback: number) {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n >= min ? Math.min(max, n) : fallback;
}

export default function QrSheetsPage() {
  const [mode, setMode] = useState<'product' | 'text'>('product');
  const [product, setProduct] = useState<Product | null>(null);
  const [text, setText] = useState('');
  const [sizeStr, setSizeStr] = useState(String(DEFAULT_SIZE));
  const [pagesStr, setPagesStr] = useState('1');
  const [showCode, setShowCode] = useState(true);
  const [guides, setGuides] = useState(true);

  const code = mode === 'product' ? (product ? labelCode(product) : '') : text.trim();
  const caption = !showCode ? '' : mode === 'product' ? (product?.sku ?? '') : code;
  const mm = clampInt(sizeStr, MIN_SIZE, MAX_SIZE, DEFAULT_SIZE);
  const pages = clampInt(pagesStr, 1, MAX_PAGES, 1);

  const cellW = mm + CELL_PAD * 2;
  const cellH = mm + CELL_PAD * 2 + (caption ? CAPTION_H : 0);
  const cols = Math.max(1, Math.floor((PAGE_W - MARGIN * 2) / cellW));
  const rows = Math.max(1, Math.floor((PAGE_H - MARGIN * 2) / cellH));
  const perPage = cols * rows;
  const total = perPage * pages;

  // Preview: the first page, scaled to fit its card
  const ref = useRef<HTMLDivElement>(null);
  const [avail, setAvail] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setAvail(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, [code]);
  const previewScale = avail ? Math.min(1.2, (avail - 48) / (PAGE_W * PX_PER_MM)) : 0.6;

  const ready = code.length > 0 && code.length <= MAX_TEXT;

  return (
    <div>
      {/* Later @page rules win over the app default; margin 0 hides the browser's own header and footer text */}
      <style>{`@media print { @page { size: A4; margin: 0; } .qr-sheet-page { break-after: page; } .qr-sheet-page:last-child { break-after: auto; } }`}</style>
      {ready && <QrSprite text={code} />}
      <PageHeader
        title="QR sheets"
        subtitle="Fill A4 pages with small QR codes, ready to print and cut."
        back={{ href: '/products', label: 'Products' }}
        actions={
          <Button variant="primary" disabled={!ready} onClick={() => window.print()}>
            <Printer className="h-4 w-4" strokeWidth={1.75} aria-hidden />
            Print {ready ? `${pages} page${pages === 1 ? '' : 's'}` : 'sheets'}
          </Button>
        }
      />

      <div className="no-print grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Card>
          <CardHeader
            title="Preview"
            actions={ready ? <span className="text-[12px] text-zinc-500">Page 1 of {pages}</span> : undefined}
          />
          {!ready ? (
            <EmptyState title={code.length > MAX_TEXT ? `Keep the text under ${MAX_TEXT} characters.` : 'Choose what the QR should contain.'} />
          ) : (
            <div ref={ref} className="overflow-hidden bg-zinc-100 p-6">
              <div className="mx-auto border border-zinc-300 shadow-sm" style={{ width: PAGE_W * PX_PER_MM * previewScale, height: PAGE_H * PX_PER_MM * previewScale, overflow: 'hidden' }}>
                <div data-testid="qr-sheet-preview" style={{ zoom: previewScale }}>
                  <Sheet cols={cols} rows={rows} cellW={cellW} cellH={cellH} mm={mm} caption={caption} guides={guides} />
                </div>
              </div>
            </div>
          )}
        </Card>

        <Card className="h-fit">
          <CardHeader title="Sheet settings" />
          <div className="space-y-5 p-4">
            <fieldset>
              <legend className="mb-1.5 text-[13px] font-medium text-zinc-700">QR contains</legend>
              <div className="grid grid-cols-2 gap-2">
                {([['product', 'A product'], ['text', 'Custom text']] as const).map(([v, l]) => (
                  <label key={v} className={cn('flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-[13px] font-medium', mode === v ? 'border-zinc-900 text-zinc-900' : 'border-zinc-200 text-zinc-600 hover:border-zinc-300')}>
                    <input type="radio" className="accent-brand-600" checked={mode === v} onChange={() => setMode(v)} />
                    {l}
                  </label>
                ))}
              </div>
            </fieldset>

            {mode === 'product' ? (
              <Field label="Product" hint="Scanning it in the worker app finds this product.">
                {product ? (
                  <div className="flex items-center justify-between gap-2 rounded-md border border-zinc-200 px-3 py-2 text-[13px]">
                    <div className="min-w-0">
                      <div className="truncate font-medium text-zinc-900">{product.name}</div>
                      <div className="font-mono text-[12px] text-zinc-500">{labelCode(product)}</div>
                    </div>
                    <button type="button" onClick={() => setProduct(null)} className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700" aria-label="Choose another product">
                      <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  </div>
                ) : (
                  <ProductPicker value={null} onSelect={setProduct} />
                )}
              </Field>
            ) : (
              <Field label="Text" htmlFor="qr-text" hint="Anything: a code, a link, a shelf name.">
                <Input id="qr-text" value={text} maxLength={MAX_TEXT} onChange={(e) => setText(e.target.value)} placeholder="e.g. SHELF-A1" />
              </Field>
            )}

            <div className="grid grid-cols-2 gap-3">
              <Field label="QR size (mm)" htmlFor="qr-size" hint={`${MIN_SIZE} to ${MAX_SIZE}`}>
                <Input id="qr-size" inputMode="numeric" className="tabular-nums" value={sizeStr} onChange={(e) => setSizeStr(e.target.value.replace(/\D/g, ''))} onBlur={() => setSizeStr(String(mm))} />
              </Field>
              <Field label="Pages" htmlFor="qr-pages" hint={`Up to ${MAX_PAGES}`}>
                <Input id="qr-pages" inputMode="numeric" className="tabular-nums" value={pagesStr} onChange={(e) => setPagesStr(e.target.value.replace(/\D/g, ''))} onBlur={() => setPagesStr(String(pages))} />
              </Field>
            </div>

            <div className="space-y-2 text-[13px] text-zinc-700">
              <label className="flex items-center gap-2"><input type="checkbox" className="accent-brand-600" checked={showCode} onChange={(e) => setShowCode(e.target.checked)} /> Print the code under each QR</label>
              <label className="flex items-center gap-2"><input type="checkbox" className="accent-brand-600" checked={guides} onChange={(e) => setGuides(e.target.checked)} /> Cut lines</label>
            </div>

            <div className="rounded-md bg-zinc-50 px-3 py-2.5 text-[13px] text-zinc-700">
              <div><span className="tabular-nums font-medium text-zinc-900">{cols} × {rows}</span> grid, <span className="tabular-nums font-medium text-zinc-900">{perPage}</span> per page</div>
              <div><span className="tabular-nums font-medium text-zinc-900">{total.toLocaleString('en-IN')}</span> QR codes on {pages} page{pages === 1 ? '' : 's'}</div>
            </div>

            <Alert>In the print dialog, pick A4 paper, margins None and scale 100%. Any other scale changes the QR size.</Alert>
          </div>
        </Card>
      </div>

      {/* What actually prints: every page, at exact millimetre sizes */}
      {ready && (
        <div className="print-only">
          {Array.from({ length: pages }, (_, n) => (
            <Sheet key={n} cols={cols} rows={rows} cellW={cellW} cellH={cellH} mm={mm} caption={caption} guides={guides} />
          ))}
        </div>
      )}
    </div>
  );
}
