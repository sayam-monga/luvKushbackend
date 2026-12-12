/** Pure state for receiving boxes: pick a product, scan a blank sticker, confirm the box quantity. */

export interface ReceiveProduct {
  id: string; sku: string; name: string;
  baseUnit: string;
  units: { unitId: string; unitCode: string; isBase: boolean; conversionFactor: string; isDefaultPack?: boolean }[];
}
export interface ReceivedBox { code: string; quantity: number }
export interface ReceiveState {
  product: ReceiveProduct | null;
  /** Number of packages planned for this receive session; progress changes only after a successful bind. */
  expectedBoxes: number | null;
  /** Usual box size in base units; every new box starts at this */
  defaultQty: number;
  /** Sticker scanned and waiting for the worker's confirmation */
  pending: { code: string; quantity: number } | null;
  boxes: ReceivedBox[];
  /** Set when a scan was refused on the phone (same sticker twice) */
  notice: string | null;
}
export const initialReceive: ReceiveState = { product: null, expectedBoxes: null, defaultQty: 1, pending: null, boxes: [], notice: null };

/** Largest sensible box so a slip of the finger (an extra zero) is caught before it books stock. */
export const MAX_BOX_QTY = 100000;
/** Prisma stores sticker quantities to four decimal places, so keep typed amounts within that precision. */
export const MIN_BOX_QTY = 0.0001;

/** Prefer the configured pack unit; older product responses fall back to the largest conversion factor. */
export function usualBoxQty(p: Pick<ReceiveProduct, 'units'>): number {
  const marked = p.units.find((u) => !u.isBase && u.isDefaultPack);
  if (marked) {
    const factor = Number(marked.conversionFactor);
    if (Number.isFinite(factor) && factor > 0) return factor;
  }
  const factors = p.units.map((u) => Number(u.conversionFactor)).filter((f) => Number.isFinite(f) && f > 0);
  return factors.length ? Math.max(...factors) : 1;
}

export function clampBoxQty(v: number): number {
  if (!Number.isFinite(v)) return MIN_BOX_QTY;
  return Number(Math.min(MAX_BOX_QTY, Math.max(MIN_BOX_QTY, v)).toFixed(4));
}

/** Typed entry accepts fractional base units while ignoring scanner/input noise; empty is "not entered yet". */
export function parseBoxQty(text: string, step = 1): number | null {
  const cleaned = text.trim().replace(/,/g, '.').replace(/[^0-9.]/g, '');
  const point = cleaned.indexOf('.');
  const normalized = point < 0 ? cleaned : `${cleaned.slice(0, point + 1)}${cleaned.slice(point + 1).replace(/\./g, '')}`;
  if (!normalized || normalized === '.') return null;
  const value = Number(normalized);
  if (step === 1 && !Number.isInteger(value)) return null;
  if (!Number.isFinite(value)) return null;
  return value > 0 ? clampBoxQty(value) : null;
}

/** Package count must be a positive whole number; decimal subunit quantities are handled separately. */
export function parseExpectedBoxes(text: string): number | null {
  const digits = text.trim();
  if (!/^\d+$/.test(digits)) return null;
  const count = Number(digits);
  return Number.isSafeInteger(count) && count > 0 ? count : null;
}

export type ReceiveAction =
  | { type: 'select_product'; product: ReceiveProduct }
  | { type: 'set_expected_boxes'; count: number }
  | { type: 'change_expected_boxes' }
  | { type: 'scanned'; code: string }
  | { type: 'set_quantity'; quantity: number }
  | { type: 'cancel_pending' }
  | { type: 'bound'; code: string; quantity: number }
  | { type: 'dismiss_notice' }
  | { type: 'reset' };

export function receiveReducer(s: ReceiveState, a: ReceiveAction): ReceiveState {
  switch (a.type) {
    case 'select_product':
      return { ...initialReceive, product: a.product, defaultQty: clampBoxQty(usualBoxQty(a.product)) };
    case 'set_expected_boxes':
      if (!s.product || !Number.isSafeInteger(a.count) || a.count < 1 || a.count < s.boxes.length) return s;
      return { ...s, expectedBoxes: a.count };
    case 'change_expected_boxes':
      return s.product && s.expectedBoxes !== null ? { ...s, expectedBoxes: null, pending: null, notice: null } : s;
    case 'scanned':
      if (!s.product) return s;
      if (s.expectedBoxes === null) return { ...s, notice: 'Enter how many boxes arrived first.' };
      if (s.boxes.length >= s.expectedBoxes) return { ...s, notice: 'All planned boxes have been received.' };
      if (s.boxes.some((b) => b.code === a.code)) return { ...s, pending: null, notice: `${a.code} was already received in this session.` };
      return { ...s, pending: { code: a.code, quantity: s.defaultQty }, notice: null };
    case 'set_quantity':
      return s.pending ? { ...s, pending: { ...s.pending, quantity: clampBoxQty(a.quantity) } } : s;
    case 'cancel_pending':
      return { ...s, pending: null };
    case 'bound':
      return { ...s, pending: null, notice: null, boxes: [...s.boxes, { code: a.code, quantity: a.quantity }] };
    case 'dismiss_notice':
      return { ...s, notice: null };
    case 'reset':
      return initialReceive;
  }
}

export const receiveTotal = (boxes: ReceivedBox[]) => boxes.reduce((t, b) => t + b.quantity, 0);
export const receiveProgress = (s: Pick<ReceiveState, 'boxes' | 'expectedBoxes'>) => ({ received: s.boxes.length, expected: s.expectedBoxes ?? 0, complete: s.expectedBoxes !== null && s.boxes.length >= s.expectedBoxes });
/** True when the quantity is the usual box, so the confirm is a single tap with nothing to adjust. */
export const isDefaultQty = (s: ReceiveState) => !!s.pending && s.pending.quantity === s.defaultQty;
