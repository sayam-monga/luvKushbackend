import type { OrderItemView, OrderView, QrView } from '@wholesaleos/contracts';
import { bodyAwareMessage, type ApiErrorBody } from './api/errors';

/** Pure packing logic: no React, no network. The screen renders what these functions say. */

export type LineState = 'done' | 'short' | 'open';

const n = (s: string | number) => Number(s);

/** Mirrors the server: a line is finished when fully packed or reported short. */
export function lineState(i: Pick<OrderItemView, 'baseQuantity' | 'pickedBase' | 'isShort'>): LineState {
  if (n(i.pickedBase) >= n(i.baseQuantity)) return 'done';
  if (i.isShort) return 'short';
  return 'open';
}

export function lineProgress(i: Pick<OrderItemView, 'baseQuantity' | 'pickedBase'>): number {
  const q = n(i.baseQuantity);
  if (q <= 0) return 1;
  return Math.max(0, Math.min(1, n(i.pickedBase) / q));
}

/** "Auto Hinge 35mm, need 15 PCS (ordered 15 PCS)": the ordered part only when the order unit differs from the base unit. */
export function needText(i: Pick<OrderItemView, 'baseQuantity' | 'baseUnit' | 'quantity' | 'unitCode'>): string {
  const base = `Need ${qty(i.baseQuantity)} ${i.baseUnit}`;
  return i.unitCode === i.baseUnit ? base : `${base} (ordered ${qty(i.quantity)} ${i.unitCode})`;
}

/** "5 / 15 PCS": always base units, because stickers and stock are counted in them. */
export const packedText = (i: Pick<OrderItemView, 'baseQuantity' | 'pickedBase' | 'baseUnit'>) => `${qty(i.pickedBase)} / ${qty(i.baseQuantity)} ${i.baseUnit}`;

/** Label for one pick row: the sticker code, or loose stock counted without a sticker. */
export const pickLabel = (p: { code: string | null }) => p.code ?? 'Loose stock';

export const lineFinished = (i: OrderItemView) => lineState(i) !== 'open';

export function orderProgress(items: OrderItemView[]) {
  return { finished: items.filter(lineFinished).length, total: items.length };
}

export function openLines(items: OrderItemView[]) {
  return items.filter((i) => lineState(i) === 'open');
}

/** Client guard for item-scoped scans; the API repeats this check before consuming any box quantity. */
export function qrMatchesItem(view: Pick<QrView, 'productId' | 'forOrder'>, itemId: string, productId: string): boolean {
  return (!view.productId || view.productId === productId) && (!view.forOrder?.itemId || view.forOrder.itemId === itemId);
}

/** Lines holding stock that was packed without a sticker (code null). An order is never finished on those: every box must be scanned. */
export function looseLines(items: OrderItemView[]): OrderItemView[] {
  return items.filter((i) => i.picks.some((p) => p.code === null && n(p.quantity) > 0));
}

/** ORDER READY is the primary action only when nothing is open, at least something was packed, and every pick came from a scanned sticker. */
export function canMarkReady(items: OrderItemView[]): boolean {
  return items.length > 0 && openLines(items).length === 0 && looseLines(items).length === 0 && items.some((i) => n(i.pickedBase) > 0);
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
  | { type: 'scan_error'; code: string; message: string; body?: ApiErrorBody }
  | { type: 'dismiss_banner' }
  | { type: 'cancelled' };

/** Plain wording for sticker errors, used instead of the server text. */
const FRIENDLY_SCAN: Record<string, string> = {
  QR_NOT_BOUND: 'Sticker not linked to a product yet.',
  QR_VOID: 'This sticker was voided. Use its replacement.',
  QR_EMPTY: 'This box is empty.',
  NEEDS_STICKER: 'Loose stock is used up. Scan the box sticker.',
  UNKNOWN_QR: 'Not a registered box sticker. Scan the sticker on the box.',
};

const ERROR_TITLES: Record<string, string> = {
  WRONG_ITEM: 'Wrong item',
  ALREADY_COMPLETE: 'Already fully packed',
  OVER_PICK: 'Too many',
  UNKNOWN_CODE: 'Unknown label',
  UNKNOWN_QR: 'Unknown sticker',
  QR_NOT_BOUND: 'Not linked yet',
  QR_VOID: 'Sticker voided',
  QR_EMPTY: 'Box is empty',
  STICKER_SHORT: 'Not enough in the box',
  NEEDS_STICKER: 'Scan the box sticker',
  NOT_YOUR_ORDER: 'Someone else is packing this',
  ORDER_NOT_BEING_PACKED: 'Packing is not active',
  NETWORK_ERROR: 'No connection',
};

/** Banner text for a failed scan. WRONG_ITEM reads "Not on this order: <server message>". */
export function scanErrorBanner(code: string, message: string, body: ApiErrorBody = {}): ScanBanner {
  const title = ERROR_TITLES[code] ?? 'Scan failed';
  const text = code === 'WRONG_ITEM' ? `Not on this order: ${message}` : (bodyAwareMessage(code, message, body) ?? FRIENDLY_SCAN[code] ?? message);
  return { kind: 'error', code, title, message: text };
}

export function packReducer(s: PackState, a: PackAction): PackState {
  switch (a.type) {
    case 'scan_ok':
      return { ...s, banner: null, lastMatch: a.matched, flash: { itemId: a.matched.itemId, nonce: (s.flash?.nonce ?? 0) + 1 }, scanCount: s.scanCount + 1 };
    case 'scan_error':
      // A cancelled order surfaces as ORDER_NOT_BEING_PACKED with "cancelled" in the message (422)
      if (a.code === 'ORDER_NOT_BEING_PACKED' && /cancel/i.test(a.message)) return { ...s, cancelled: true, banner: null };
      return { ...s, banner: scanErrorBanner(a.code, a.message, a.body) };
    case 'dismiss_banner':
      return { ...s, banner: null };
    case 'cancelled':
      return { ...s, cancelled: true, banner: null };
  }
}

export function isOrderCancelled(o: Pick<OrderView, 'status'>) { return o.status === 'CANCELLED'; }
