/** Pure state for receiving boxes: pick a product, scan a blank sticker, confirm the box quantity. */

export interface ReceiveProduct {
  id: string; sku: string; name: string;
  baseUnit: string;
  units: { unitId: string; unitCode: string; isBase: boolean; conversionFactor: string }[];
}
export interface ReceivedBox { code: string; quantity: number }
export interface ReceiveState {
  product: ReceiveProduct | null;
  /** Usual box size in base units; every new box starts at this */
  defaultQty: number;
  /** Sticker scanned and waiting for the worker's confirmation */
  pending: { code: string; quantity: number } | null;
  boxes: ReceivedBox[];
  /** Set when a scan was refused on the phone (same sticker twice) */
  notice: string | null;
}
export const initialReceive: ReceiveState = { product: null, defaultQty: 1, pending: null, boxes: [], notice: null };

/** Largest sensible box so a slip of the finger (an extra zero) is caught before it books stock. */
export const MAX_BOX_QTY = 100000;

/** The product's usual box: the unit with the largest conversion factor, in base units (1 when only the base unit exists). */
export function usualBoxQty(p: Pick<ReceiveProduct, 'units'>): number {
  const factors = p.units.map((u) => Number(u.conversionFactor)).filter((f) => Number.isFinite(f) && f > 0);
  return factors.length ? Math.max(...factors) : 1;
}

export function clampBoxQty(v: number): number {
  if (!Number.isFinite(v)) return 1;
  return Math.min(MAX_BOX_QTY, Math.max(1, Math.floor(v)));
}

/** Typed entry: digits only, empty is "not entered yet". */
export function parseBoxQty(text: string): number | null {
  const d = text.replace(/[^0-9]/g, '');
  return d ? clampBoxQty(Number(d)) : null;
}

export type ReceiveAction =
  | { type: 'select_product'; product: ReceiveProduct }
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
    case 'scanned':
      if (!s.product) return s;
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
/** True when the quantity is the usual box, so the confirm is a single tap with nothing to adjust. */
export const isDefaultQty = (s: ReceiveState) => !!s.pending && s.pending.quantity === s.defaultQty;
