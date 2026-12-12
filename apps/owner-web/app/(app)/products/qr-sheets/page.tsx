'use client';

import type { QrBatchView } from '@wholesaleos/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, Button, Card, CardHeader, cn, EmptyState, ErrorAlert, ErrorState, Field, Input, Loading, PageHeader, table,
} from '@/components/ui';
import { qrApi } from '@/lib/api/endpoints';
import { useAuth } from '@/lib/auth';
import { dateTime } from '@/lib/format';
import { qrPath } from '@/lib/qr';

// A4 in millimetres
const PAGE_W = 210;
const PAGE_H = 297;
// Home and office printers cannot print to the paper edge; 8 mm clears the unprintable band on common models
const MARGIN = 8;
// Quiet zone around each QR inside its cell. The QR standard asks for 4 modules; at 15 mm a module is about
// 0.6 mm, so 2 mm is about 3 to 4 modules and scanners still lock on reliably
const CELL_PAD = 2;
// Height reserved under the QR when the code is printed beneath it: one line, or two for box sticker
// codes (WQ-000124 on top, the random part K7M3QX below), which are too wide for one line at 15 mm
const CAPTION_H = 3.2;
const CAPTION_H_TWO_LINES = 5.6;
// Size limits in mm: below 10 mm phone and handheld scanners struggle; above 40 mm the grid is no longer "small QRs"
const MIN_SIZE = 10;
const MAX_SIZE = 40;
const DEFAULT_SIZE = 15;
// Each page holds up to a few hundred QRs, so 50 pages is a very large print job; stops a typo from freezing the tab
const MAX_PAGES = 50;
// The API accepts at most 2000 codes per batch (contract limit), so bigger jobs register several batches in turn
const MAX_BATCH = 2000;
// Longest text a QR can hold at error correction M is about 2300 characters, but long text makes dense, unscannable
// small codes. Package codes are short; 120 keeps modules large enough at 15 mm
const MAX_TEXT = 120;
// CSS reference pixel density: 96 px per inch / 25.4 mm per inch
const PX_PER_MM = 96 / 25.4;
// Shown instead of real codes in the preview. The QR encodes a word that is not a valid sticker code, so a
// preview that is printed by mistake can never be bound to a product
const PREVIEW_TEXT = 'PREVIEW';
const PREVIEW_CAPTION = 'WQ-000000-XXXXXX';

/** Box sticker codes print on two lines: the serial people read out, then the random part. */
const captionLines = (caption: string) => (/^WQ-\d{6,}-[0-9A-Z]{6}$/.test(caption) ? [caption.slice(0, -7), caption.slice(-6)] : [caption]);

interface Item { text: string; caption: string }

/** One SVG per cell. Memoised by the code, so changing the grid or the zoom never recomputes a QR. */
const QrCell = memo(function QrCell({ text, caption, mm, w, h, guides }: { text: string; caption: string; mm: number; w: number; h: number; guides: boolean }) {
  const { size, d } = qrPath(text);
  return (
    <div
      style={{
        width: `${w}mm`, height: `${h}mm`, boxSizing: 'border-box', padding: `${CELL_PAD}mm`, background: '#fff', color: '#000',
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-start',
        outline: guides ? '0.15mm dashed #a1a1aa' : undefined, outlineOffset: '-0.075mm',
      }}
    >
      <svg width={`${mm}mm`} height={`${mm}mm`} viewBox={`0 0 ${size} ${size}`} data-qr-cell data-code={text} style={{ display: 'block', flexShrink: 0 }}>
        <rect width={size} height={size} fill="#fff" />
        <path d={d} fill="#000" shapeRendering="crispEdges" />
      </svg>
      {caption && captionLines(caption).map((line, i) => (
        <div key={i} style={{ fontFamily: 'var(--font-mono)', fontSize: '2.2mm', fontWeight: 600, lineHeight: 1, marginTop: i ? '0.2mm' : '0.6mm', whiteSpace: 'nowrap', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {line}
        </div>
      ))}
    </div>
  );
});

const Sheet = memo(function Sheet({ items, cols, cellW, cellH, mm, guides }: {
  items: Item[]; cols: number; cellW: number; cellH: number; mm: number; guides: boolean;
}) {
  return (
    <div className="qr-sheet-page" style={{ width: `${PAGE_W}mm`, height: `${PAGE_H}mm`, boxSizing: 'border-box', padding: `${MARGIN}mm`, background: '#fff', overflow: 'hidden' }}>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${cols}, ${cellW}mm)`, gridAutoRows: `${cellH}mm`, justifyContent: 'center', alignContent: 'start' }}>
        {items.map((it, n) => <QrCell key={n} text={it.text} caption={it.caption} mm={mm} w={cellW} h={cellH} guides={guides} />)}
      </div>
    </div>
  );
});

function clampInt(v: string, min: number, max: number, fallback: number) {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n >= min ? Math.min(max, n) : fallback;
}

interface Registration { total: number; batches: QrBatchView[]; codes: string[] }
interface PrintJob { id: number; items: Item[] }

function rangeText(batches: QrBatchView[]) {
  const first = batches[0], last = batches[batches.length - 1];
  const nums = first.number === last.number ? `Batch #${first.number} registered` : `Batches #${first.number} to #${last.number} registered`;
  return `${nums}: ${first.firstCode} to ${last.lastCode}`;
}

export default function QrSheetsPage() {
  const qc = useQueryClient();
  const { can } = useAuth();
  const [mode, setMode] = useState<'blank' | 'text'>('blank');
  const [text, setText] = useState('');
  const [sizeStr, setSizeStr] = useState(String(DEFAULT_SIZE));
  const [pagesStr, setPagesStr] = useState('1');
  const [showCode, setShowCode] = useState(true);
  const [guides, setGuides] = useState(true);
  const [reg, setReg] = useState<Registration | null>(null);
  const [job, setJob] = useState<PrintJob | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [registering, setRegistering] = useState(false);
  const jobSeq = useRef(0);

  const mm = clampInt(sizeStr, MIN_SIZE, MAX_SIZE, DEFAULT_SIZE);
  const pages = clampInt(pagesStr, 1, MAX_PAGES, 1);
  const captioned = mode === 'blank' ? showCode : showCode && text.trim().length > 0;

  const cellW = mm + CELL_PAD * 2;
  const cellH = mm + CELL_PAD * 2 + (captioned ? (mode === 'blank' ? CAPTION_H_TWO_LINES : CAPTION_H) : 0);
  const cols = Math.max(1, Math.floor((PAGE_W - MARGIN * 2) / cellW));
  const rows = Math.max(1, Math.floor((PAGE_H - MARGIN * 2) / cellH));
  const perPage = cols * rows;
  const total = perPage * pages;

  const textOk = text.trim().length > 0 && text.trim().length <= MAX_TEXT;
  const ready = mode === 'blank' || textOk;

  // Preview: page 1 only, scaled to fit its card. Never registers anything.
  const previewItems = useMemo<Item[]>(() => {
    const t = mode === 'blank' ? PREVIEW_TEXT : text.trim();
    const c = !showCode ? '' : mode === 'blank' ? PREVIEW_CAPTION : t;
    return Array.from({ length: perPage }, () => ({ text: t || PREVIEW_TEXT, caption: c }));
  }, [mode, text, showCode, perPage]);

  const ref = useRef<HTMLDivElement>(null);
  const [avail, setAvail] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setAvail(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ready]);
  const previewScale = avail ? Math.min(1.2, (avail - 48) / (PAGE_W * PX_PER_MM)) : 0.6;

  // Print once the sheets for this job are in the DOM (two frames: React commit, then layout)
  useEffect(() => {
    if (!job) return;
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => { raf2 = requestAnimationFrame(() => window.print()); });
    return () => { cancelAnimationFrame(raf1); cancelAnimationFrame(raf2); };
  }, [job?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Drop the hidden sheets once the print dialog closes: thousands of cells would otherwise re-render on every settings change
  useEffect(() => {
    const clear = () => setJob(null);
    window.addEventListener('afterprint', clear);
    return () => window.removeEventListener('afterprint', clear);
  }, []);

  const toItems = useCallback((codes: string[]): Item[] => codes.map((c) => ({ text: c, caption: showCode ? c : '' })), [showCode]);
  const startJob = useCallback((items: Item[]) => { jobSeq.current += 1; setJob({ id: jobSeq.current, items }); }, []);

  /** Registers whatever is still missing for this total (resuming after a partial failure), then prints. */
  const printBlank = async () => {
    setError(null);
    let cur: Registration = reg && reg.total === total ? reg : { total, batches: [], codes: [] };
    if (cur.codes.length < total) {
      setRegistering(true);
      try {
        while (cur.codes.length < total) {
          const res = await qrApi.createBatch(Math.min(MAX_BATCH, total - cur.codes.length));
          cur = { total, batches: [...cur.batches, res.batch], codes: [...cur.codes, ...res.codes] };
          setReg(cur);
        }
        qc.invalidateQueries({ queryKey: ['qr', 'batches'] });
      } catch (e) {
        setError(e);
        qc.invalidateQueries({ queryKey: ['qr', 'batches'] });
        return;
      } finally {
        setRegistering(false);
      }
    }
    startJob(toItems(cur.codes));
  };

  const printText = () => startJob(Array.from({ length: total }, () => ({ text: text.trim(), caption: captioned ? text.trim() : '' })));

  const reprint = useMutation({
    mutationFn: (id: string) => qrApi.batchCodes(id),
    onSuccess: (r) => {
      if (r.codes.some((c) => c.status !== 'BLANK')) {
        setError(new Error('This batch contains stickers already on boxes or voided. Use the sticker replacement flow instead of printing duplicate codes.'));
        return;
      }
      startJob(toItems(r.codes.map((c) => c.code)));
    },
  });

  const batches = useQuery({ queryKey: ['qr', 'batches'], queryFn: qrApi.batches, enabled: can('inventory.read') });

  const regComplete = mode === 'blank' && reg && reg.total === total && reg.codes.length === total;
  const regPartial = mode === 'blank' && reg && reg.total === total && reg.codes.length < total;
  const jobPages = job ? Math.ceil(job.items.length / perPage) : 0;

  const printLabel = mode === 'blank'
    ? regComplete ? `Print again (${pages} page${pages === 1 ? '' : 's'})` : `Register and print ${pages} page${pages === 1 ? '' : 's'}`
    : `Print ${pages} page${pages === 1 ? '' : 's'}`;

  return (
    <div>
      {/* Later @page rules win over the app default; margin 0 hides the browser's own header and footer text */}
      <style>{`@media print { @page { size: A4; margin: 0; } .qr-sheet-page { break-after: page; } .qr-sheet-page:last-child { break-after: auto; } }`}</style>
      <PageHeader
        title="Sticker sheets"
        subtitle="Print a run of unique sticker codes. Each code is one box: stick it on, then scan it when the stock is received."
        back={{ href: '/products', label: 'Products' }}
        actions={
          <Button variant="primary" disabled={!ready || registering || (mode === 'blank' && !can('inventory.adjust'))} loading={registering} onClick={mode === 'blank' ? printBlank : printText}>
            {!registering && <Printer className="h-4 w-4" strokeWidth={1.75} aria-hidden />}
            {registering ? 'Registering codes' : printLabel}
          </Button>
        }
      />

      <div className="no-print grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-4">
          {mode === 'blank' && (regComplete || regPartial || error != null) && (
            <div className="space-y-2">
              {regComplete && <Alert tone="success">{rangeText(reg!.batches)}. Printing again reuses the same codes; change the size or pages to register new ones.</Alert>}
              {regPartial && <Alert tone="warning">{reg!.codes.length.toLocaleString('en-IN')} of {total.toLocaleString('en-IN')} codes are registered so far ({rangeText(reg!.batches)}). Print again to register the rest.</Alert>}
              <ErrorAlert error={error} />
            </div>
          )}
          {mode === 'text' && error != null && <ErrorAlert error={error} />}
          <Card>
            <CardHeader
              title="Preview"
              actions={ready ? <span className="text-[12px] text-zinc-500">Page 1 of {pages}</span> : undefined}
            />
            {!ready ? (
              <EmptyState title={text.trim().length > MAX_TEXT ? `Keep the text under ${MAX_TEXT} characters.` : 'Type the text the QR should contain.'} />
            ) : (
              <>
                {mode === 'blank' && (
                  <div className="border-b border-zinc-200 bg-zinc-50 px-4 py-2 text-[12px] text-zinc-600" data-testid="preview-note">
                    Preview, codes are assigned when you print. Nothing is registered until you click the print button.
                  </div>
                )}
                <div ref={ref} className="overflow-hidden bg-zinc-100 p-6">
                  <div className="mx-auto border border-zinc-300 shadow-sm" style={{ width: PAGE_W * PX_PER_MM * previewScale, height: PAGE_H * PX_PER_MM * previewScale, overflow: 'hidden' }}>
                    <div data-testid="qr-sheet-preview" style={{ zoom: previewScale }}>
                      <Sheet items={previewItems} cols={cols} cellW={cellW} cellH={cellH} mm={mm} guides={guides} />
                    </div>
                  </div>
                </div>
              </>
            )}
          </Card>

          {mode === 'blank' && (
            <Card>
              <CardHeader title="Previous batches" />
              {batches.isLoading ? <Loading /> : batches.isError ? <ErrorState error={batches.error} onRetry={() => batches.refetch()} /> : !batches.data?.length ? (
                <EmptyState title="No batches yet. Registered runs show up here so you can print them again." />
              ) : (
                <div className={table.wrap}>
                  {reprint.isError && <div className="p-3"><ErrorAlert error={reprint.error} /></div>}
                  <table className={table.table}>
                    <thead className={table.thead}>
                      <tr>
                        <th className={table.th}>Batch</th>
                        <th className={table.th}>Codes</th>
                        <th className={table.thNum}>Count</th>
                        <th className={table.th}>Created</th>
                        <th className={table.th}><span className="sr-only">Actions</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {batches.data.map((b) => (
                        <tr key={b.id} className={table.tr} data-testid="batch-row">
                          <td className={`${table.td} font-medium tabular-nums text-zinc-900`}>#{b.number}</td>
                          <td className={`${table.td} font-mono text-[12px] text-zinc-700`}>{b.firstCode} to {b.lastCode}</td>
                          <td className={table.tdNum}>{b.count.toLocaleString('en-IN')}</td>
                          <td className={`${table.td} text-zinc-600`}>{dateTime(b.createdAt)}{b.createdByName ? ` · ${b.createdByName}` : ''}</td>
                          <td className={`${table.td} text-right`}>
                            <Button size="sm" disabled={!can('inventory.adjust') || (reprint.isPending && reprint.variables !== b.id)} loading={reprint.isPending && reprint.variables === b.id} onClick={() => reprint.mutate(b.id)}>
                              Reprint
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}
        </div>

        <Card className="h-fit">
          <CardHeader title="Sheet settings" />
          <div className="space-y-5 p-4">
            {mode === 'blank' && !can('inventory.adjust') && <p className="text-[12px] text-amber-800">Registering blank stickers needs manager permission. Custom text QR sheets are still available.</p>}
            <fieldset>
              <legend className="mb-1.5 text-[13px] font-medium text-zinc-700">QR contains</legend>
              <div className="grid grid-cols-2 gap-2">
                {([['blank', 'New blank stickers'], ['text', 'Custom text']] as const).map(([v, l]) => (
                  <label key={v} className={cn('flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-[13px] font-medium', mode === v ? 'border-zinc-900 text-zinc-900' : 'border-zinc-200 text-zinc-600 hover:border-zinc-300')}>
                    <input type="radio" className="accent-brand-600" checked={mode === v} onChange={() => { setMode(v); setError(null); }} />
                    {l}
                  </label>
                ))}
              </div>
            </fieldset>

            {mode === 'text' && (
              <Field label="Text" htmlFor="qr-text" hint="Anything: a code, a link, a shelf name. The same QR is repeated on every cell.">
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
              <div data-testid="qr-total"><span className="tabular-nums font-medium text-zinc-900">{total.toLocaleString('en-IN')}</span> {mode === 'blank' ? 'unique codes' : 'QR codes'} on {pages} page{pages === 1 ? '' : 's'}</div>
              {mode === 'blank' && total > MAX_BATCH && <div className="mt-1 text-zinc-500">Registered as {Math.ceil(total / MAX_BATCH)} batches of up to {MAX_BATCH.toLocaleString('en-IN')}.</div>}
            </div>

            <Alert>In the print dialog, pick A4 paper, margins None and scale 100%. Any other scale changes the QR size.</Alert>
          </div>
        </Card>
      </div>

      {/* What actually prints: every page, at exact millimetre sizes. Absent until a print is requested. */}
      {job && (
        <div className="print-only" data-testid="print-area" data-pages={jobPages}>
          {Array.from({ length: jobPages }, (_, n) => (
            <Sheet key={`${job.id}-${n}`} items={job.items.slice(n * perPage, (n + 1) * perPage)} cols={cols} cellW={cellW} cellH={cellH} mm={mm} guides={guides} />
          ))}
        </div>
      )}
    </div>
  );
}
