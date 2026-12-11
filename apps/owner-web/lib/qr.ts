import QRCode from 'qrcode';

/**
 * What a package label encodes: the product's first barcode if it has one, else its SKU.
 * The API's scan endpoint resolves either (POST /orders/:id/scan), so the worker app counts it.
 */
export function labelCode(p: { sku: string; barcodes: string[] }): string {
  return p.barcodes[0] ?? p.sku;
}

// Thousands of unique stickers share the cache; ~2000 entries of ~1 KB each keeps one print run in memory
// without ever recomputing a code, and the cap stops a long session from growing without bound
const PATH_CACHE_MAX = 5000;
const pathCache = new Map<string, { size: number; d: string }>();

/**
 * QR modules as one SVG path, built synchronously so the preview and print never wait.
 * Error correction M survives small smudges and creases on packaging while keeping modules
 * large enough to scan at 25 mm. Horizontal runs of dark modules become one segment each,
 * which roughly halves the path size, and results are memoised by text.
 */
export function qrPath(text: string): { size: number; d: string } {
  const hit = pathCache.get(text);
  if (hit) return hit;
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const n = qr.modules.size;
  const data = qr.modules.data;
  let d = '';
  for (let y = 0; y < n; y++) {
    let x = 0;
    while (x < n) {
      if (!data[y * n + x]) { x++; continue; }
      let run = 1;
      while (x + run < n && data[y * n + x + run]) run++;
      d += `M${x} ${y}h${run}v1h-${run}z`;
      x += run;
    }
  }
  const out = { size: n, d };
  if (pathCache.size >= PATH_CACHE_MAX) pathCache.clear();
  pathCache.set(text, out);
  return out;
}
