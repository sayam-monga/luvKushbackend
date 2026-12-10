import type { OrderItemView, OrderView } from '@wholesaleos/contracts';

/** Pure packing logic: no React, no network. The screen renders what these functions say. */

export type LineState = 'done' | 'short' | 'open';

const n = (s: string | number) => Number(s);

/** Mirrors the server: a line is finished when fully packed or reported short. */
export function lineState(i: Pick<OrderItemView, 'quantity' | 'pickedQuantity' | 'isShort'>): LineState {
  if (n(i.pickedQuantity) >= n(i.quantity)) return 'done';
  if (i.isShort) return 'short';
  return 'open';
}

export function lineProgress(i: Pick<OrderItemView, 'quantity' | 'pickedQuantity'>): number {
  const q = n(i.quantity);
  if (q <= 0) return 1;
  return Math.max(0, Math.min(1, n(i.pickedQuantity) / q));
}

export const lineFinished = (i: OrderItemView) => lineState(i) !== 'open';

export function orderProgress(items: OrderItemView[]) {
  return { finished: items.filter(lineFinished).length, total: items.length };
}

export function openLines(items: OrderItemView[]) {
  return items.filter((i) => lineState(i) === 'open');
}

/** ORDER READY is the primary action only when nothing is open and at least something was packed. */
export function canMarkReady(items: OrderItemView[]): boolean {
  return items.length > 0 && openLines(items).length === 0 && items.some((i) => n(i.pickedQuantity) > 0);
}

export function readySummary(items: OrderItemView[]) {
  const packed = items.filter((i) => lineState(i) === 'done');
  const short = items.filter((i) => lineState(i) === 'short');
  return { packed, short, open: openLines(items) };
}

/** Trim ".0000" for display; quantities are shown as whole numbers when they are whole. */
export function qty(s: string | number): string {
  const v = n(s);
  return Number.isInteger(v) ? String(v) : String(Number(v.toFixed(4)));
}

// ───────────── scan result state ─────────────

export interface ScanBanner { kind: 'error'; code: string; title: string; message: string }
export interface PackState {
  /** Line that just changed, so the list can flash it. `nonce` makes repeated scans of one line re-trigger. */
  flash: { itemId: string; nonce: number } | null;
  banner: ScanBanner | null;
  /** Last accepted line, shown in the scanner overlay */
  lastMatch: { itemId: string; sku: string; description: string } | null;
  cancelled: boolean;
  scanCount: number;
}

export const initialPackState: PackState = { flash: null, banner: null, lastMatch: null, cancelled: false, scanCount: 0 };

export type PackAction =
  | { type: 'scan_ok'; matched: { itemId: string; sku: string; description: string } }
  | { type: 'scan_error'; code: string; message: string }
  | { type: 'dismiss_banner' }
  | { type: 'cancelled' };

const ERROR_TITLES: Record<string, string> = {
  WRONG_ITEM: 'Wrong item',
  ALREADY_COMPLETE: 'Already fully packed',
  OVER_PICK: 'Too many',
  UNKNOWN_CODE: 'Unknown label',
  NOT_YOUR_ORDER: 'Someone else is packing this',
  ORDER_NOT_BEING_PACKED: 'Packing is not active',
  NETWORK_ERROR: 'No connection',
};

/** Banner text for a failed scan. WRONG_ITEM reads "Not on this order: <server message>". */
export function scanErrorBanner(code: string, message: string): ScanBanner {
  const title = ERROR_TITLES[code] ?? 'Scan failed';
  const text = code === 'WRONG_ITEM' ? `Not on this order: ${message}` : message;
  return { kind: 'error', code, title, message: text };
}

export function packReducer(s: PackState, a: PackAction): PackState {
  switch (a.type) {
    case 'scan_ok':
      return { ...s, banner: null, lastMatch: a.matched, flash: { itemId: a.matched.itemId, nonce: (s.flash?.nonce ?? 0) + 1 }, scanCount: s.scanCount + 1 };
    case 'scan_error':
      // A cancelled order surfaces as ORDER_NOT_BEING_PACKED with "cancelled" in the message (422)
      if (a.code === 'ORDER_NOT_BEING_PACKED' && /cancel/i.test(a.message)) return { ...s, cancelled: true, banner: null };
      return { ...s, banner: scanErrorBanner(a.code, a.message) };
    case 'dismiss_banner':
      return { ...s, banner: null };
    case 'cancelled':
      return { ...s, cancelled: true, banner: null };
  }
}

export function isOrderCancelled(o: Pick<OrderView, 'status'>) { return o.status === 'CANCELLED'; }
