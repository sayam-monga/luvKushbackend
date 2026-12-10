import QRCode from 'qrcode';

/**
 * What a package label encodes: the product's first barcode if it has one, else its SKU.
 * The API's scan endpoint resolves either (POST /orders/:id/scan), so the worker app counts it.
 */
export function labelCode(p: { sku: string; barcodes: string[] }): string {
  return p.barcodes[0] ?? p.sku;
}

/**
 * QR modules as one SVG path, built synchronously so the preview and print never wait.
 * Error correction M survives small smudges and creases on packaging while keeping modules
 * large enough to scan at 25 mm.
 */
export function qrPath(text: string): { size: number; d: string } {
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const n = qr.modules.size;
  const data = qr.modules.data;
  let d = '';
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (data[y * n + x]) d += `M${x} ${y}h1v1h-1z`;
    }
  }
  return { size: n, d };
}
