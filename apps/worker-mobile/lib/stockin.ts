/** Pure state for the "Add stock" counter: scanning a package QR adds +1 of the chosen unit. */

export interface StockProduct {
  id: string; sku: string; name: string;
  units: { unitId: string; unitCode: string; isBase: boolean; conversionFactor: string }[];
}

export interface StockInState {
  product: StockProduct | null;
  unitId: string | null;
  count: number;
  /** Deltas applied by scans or +/-, newest last, for undo */
  history: number[];
  /** Loud warning after scanning a different product's QR; nothing was counted */
  warning: { scannedName: string; scannedSku: string } | null;
}

export const initialStockIn: StockInState = { product: null, unitId: null, count: 0, history: [], warning: null };

export type StockInAction =
  | { type: 'select_product'; product: StockProduct }
  | { type: 'set_unit'; unitId: string }
  | { type: 'scan'; productId: string; name: string; sku: string }
  | { type: 'inc' } | { type: 'dec' }
  | { type: 'set_count'; count: number }
  | { type: 'undo' }
  | { type: 'dismiss_warning' }
  | { type: 'reset' };

/** Default unit: the largest non-base unit (packages), else base. */
export function defaultUnitId(p: StockProduct): string {
  const nonBase = p.units.filter((u) => !u.isBase).sort((a, b) => Number(b.conversionFactor) - Number(a.conversionFactor));
  return (nonBase[0] ?? p.units.find((u) => u.isBase) ?? p.units[0]).unitId;
}

export function stockInReducer(s: StockInState, a: StockInAction): StockInState {
  switch (a.type) {
    case 'select_product':
      return { product: a.product, unitId: defaultUnitId(a.product), count: 0, history: [], warning: null };
    case 'set_unit':
      return { ...s, unitId: a.unitId };
    case 'scan':
      if (!s.product) return s;
      if (a.productId !== s.product.id) return { ...s, warning: { scannedName: a.name, scannedSku: a.sku } };
      return { ...s, count: s.count + 1, history: [...s.history, 1], warning: null };
    case 'inc': return s.product ? { ...s, count: s.count + 1, history: [...s.history, 1], warning: null } : s;
    case 'dec': return s.count > 0 ? { ...s, count: s.count - 1, history: [...s.history, -1] } : s;
    case 'set_count': {
      const c = Math.max(0, Math.floor(a.count));
      return { ...s, count: c, history: [...s.history, c - s.count], warning: null };
    }
    case 'undo': {
      if (!s.history.length) return s;
      const last = s.history[s.history.length - 1];
      return { ...s, count: Math.max(0, s.count - last), history: s.history.slice(0, -1) };
    }
    case 'dismiss_warning': return { ...s, warning: null };
    case 'reset': return initialStockIn;
  }
}

export const canConfirmStock = (s: StockInState) => !!s.product && !!s.unitId && s.count > 0;
