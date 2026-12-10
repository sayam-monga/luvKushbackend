import type { Product } from './api/types';
import { DECIMAL_INPUT } from './money';

export interface LineValues {
  product: Product;
  unitId: string;
  quantity: string;
  unitPrice: string;
  discountPercent: string;
  /** From /pricing/resolve; used to tell whether the user overrode the price */
  resolvedPrice: string | null;
  resolvedDiscount: string | null;
  taxRate: string;
  priceEdited: boolean;
}

export const sameNumber = (a: string | null, b: string | null) => a !== null && b !== null && Number(a) === Number(b);

/** A fresh line for a product, in its base unit at the product's own selling price (until pricing resolves). */
export function newLine(p: Product, quantity = '1'): LineValues {
  const base = p.units.find((u) => u.isBase) ?? p.units[0];
  return {
    product: p,
    unitId: base?.unitId ?? p.baseUnitId,
    quantity,
    unitPrice: base ? String(Number(base.sellingPrice)) : '',
    discountPercent: '0',
    resolvedPrice: null,
    resolvedDiscount: null,
    taxRate: p.taxRate,
    priceEdited: false,
  };
}

/** Scanning the same item again counts one more, like a shop counter. Returns the new list. */
export function addOrIncrement(lines: LineValues[], p: Product): LineValues[] {
  const base = p.units.find((u) => u.isBase) ?? p.units[0];
  const idx = lines.findIndex((l) => l.product.id === p.id && l.unitId === (base?.unitId ?? p.baseUnitId));
  if (idx >= 0) {
    return lines.map((l, i) => (i === idx ? { ...l, quantity: String((Number(l.quantity) || 0) + 1) } : l));
  }
  return [...lines, newLine(p)];
}

export interface BuiltItem { productId: string; unitId: string; quantity: string; unitPrice?: string; discountPercent?: string }

/**
 * Validates the lines and builds the request items. Only fields the user actually changed are
 * sent as overrides, so an untouched line never trips the pricing.override permission.
 */
export function buildItems(lines: LineValues[]): { items: BuiltItem[]; errors: Record<number, string> } {
  const errors: Record<number, string> = {};
  const items: BuiltItem[] = [];
  lines.forEach((l, i) => {
    if (!DECIMAL_INPUT.test(l.quantity) || Number(l.quantity) <= 0) errors[i] = 'Enter a quantity above 0';
    else if (l.unitPrice === '' || !DECIMAL_INPUT.test(l.unitPrice)) errors[i] = 'Enter a valid rate';
    else if (!DECIMAL_INPUT.test(l.discountPercent || '0') || Number(l.discountPercent) > 100) errors[i] = 'Discount must be 0 to 100';
    const priceChanged = l.resolvedPrice === null || !sameNumber(l.unitPrice, l.resolvedPrice);
    const discChanged = l.resolvedDiscount === null || !sameNumber(l.discountPercent || '0', l.resolvedDiscount);
    items.push({
      productId: l.product.id,
      unitId: l.unitId,
      quantity: l.quantity,
      ...(l.priceEdited && priceChanged ? { unitPrice: l.unitPrice } : {}),
      ...(l.priceEdited && discChanged ? { discountPercent: l.discountPercent || '0' } : {}),
    });
  });
  return { items, errors };
}
