import { useMemo } from 'react';
import { qrPath } from '@/lib/qr';

/** A QR code drawn as one SVG path at an exact physical size, so printed size matches the label spec. */
export function QrSvg({ text, mm }: { text: string; mm: number }) {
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
