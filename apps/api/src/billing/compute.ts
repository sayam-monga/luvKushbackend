import { Prisma } from '@prisma/client';

type Dec = Prisma.Decimal;
const D = (v: string | number | Dec) => new Prisma.Decimal(v);
/** Rupee amounts on a tax invoice are stated to the paisa. Half-up, as commonly applied for GST. */
const paise = (v: Dec) => v.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

export interface LineInput { quantity: Dec; unitPrice: Dec; discountPercent: Dec; taxRate: Dec }
export interface LineResult { gross: Dec; discount: Dec; taxable: Dec; cgst: Dec; sgst: Dec; igst: Dec; lineTotal: Dec }
export interface InvoiceTotals {
  lines: LineResult[];
  subtotal: Dec; discountTotal: Dec; taxableTotal: Dec;
  cgstTotal: Dec; sgstTotal: Dec; igstTotal: Dec;
  roundOff: Dec; grandTotal: Dec;
}

/**
 * GST computation, line by line:
 *   gross = qty × rate; discount = gross × d%; taxable = gross − discount
 *   intra-state: CGST = SGST = taxable × rate/2 each (each rounded separately)
 *   inter-state: IGST = taxable × rate
 * Grand total is rounded to the nearest rupee; the difference is the round-off.
 */
export function computeInvoice(lines: LineInput[], isInterState: boolean): InvoiceTotals {
  const results = lines.map((l): LineResult => {
    const gross = paise(l.quantity.mul(l.unitPrice));
    const discount = paise(gross.mul(l.discountPercent).div(100));
    const taxable = gross.sub(discount);
    const igst = isInterState ? paise(taxable.mul(l.taxRate).div(100)) : D(0);
    const half = isInterState ? D(0) : paise(taxable.mul(l.taxRate).div(200));
    return { gross, discount, taxable, cgst: half, sgst: half, igst, lineTotal: taxable.add(half).add(half).add(igst) };
  });
  const sum = (f: (r: LineResult) => Dec) => results.reduce((s, r) => s.add(f(r)), D(0));
  const taxableTotal = sum((r) => r.taxable);
  const cgstTotal = sum((r) => r.cgst), sgstTotal = sum((r) => r.sgst), igstTotal = sum((r) => r.igst);
  const exact = taxableTotal.add(cgstTotal).add(sgstTotal).add(igstTotal);
  const grandTotal = exact.toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP);
  return {
    lines: results,
    subtotal: sum((r) => r.gross), discountTotal: sum((r) => r.discount), taxableTotal,
    cgstTotal, sgstTotal, igstTotal, roundOff: grandTotal.sub(exact), grandTotal,
  };
}

/** Place of supply: inter-state when both state codes are known and differ. */
export const isInterState = (sellerState?: string | null, buyerState?: string | null) =>
  Boolean(sellerState && buyerState && sellerState !== buyerState);
