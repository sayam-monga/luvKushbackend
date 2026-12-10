import { num } from './format';

/**
 * Client-side estimates. These are labelled "estimate" wherever they are shown:
 * the server owns rounding, the GST split and round-off, and its figures always win.
 */

export interface EstimateLineInput {
  quantity: string;
  unitPrice: string;
  discountPercent: string;
  taxRate: string;
}

export interface LineEstimate { taxable: number; tax: number; total: number }

export function estimateLine(l: EstimateLineInput, gst: boolean): LineEstimate {
  const q = num(l.quantity);
  const p = num(l.unitPrice);
  const d = num(l.discountPercent);
  const taxable = q * p * (1 - d / 100);
  // With GST off the server taxes every line at 0, so the estimate must too
  const tax = gst ? (taxable * num(l.taxRate)) / 100 : 0;
  return { taxable, tax, total: taxable + tax };
}

export function estimateTotals(lines: EstimateLineInput[], gst: boolean): LineEstimate {
  let taxable = 0;
  let tax = 0;
  for (const l of lines) {
    const e = estimateLine(l, gst);
    taxable += e.taxable;
    tax += e.tax;
  }
  return { taxable, tax, total: taxable + tax };
}

export type BalanceTone = 'owes' | 'advance' | 'zero';

/**
 * Ledger convention: positive = the customer owes us, negative = we hold their advance.
 * Anything under half a paisa (4-place decimal residue) reads as settled.
 */
export function balanceTone(balance: string | number | null | undefined): BalanceTone {
  const n = num(balance);
  if (Math.abs(n) < 0.005) return 'zero';
  return n > 0 ? 'owes' : 'advance';
}

/** Balance after a payment, in plain numbers (estimate only). Rounded to paise to avoid float dust. */
export function balanceAfterPayment(current: string | number | null | undefined, paid: number): number {
  return Math.round((num(current) - paid) * 100) / 100;
}

/** Amount typed in a money field: digits with up to 2 decimals. */
export const MONEY_INPUT = /^\d+(\.\d{1,2})?$/;
/** Quantities, rates and discounts: up to 4 decimals, as the contracts allow. */
export const DECIMAL_INPUT = /^\d+(\.\d{1,4})?$/;

/** Strips rupee signs, commas and spaces that people paste into amount fields. */
export function cleanAmountInput(s: string): string {
  return s.replace(/[,\s₹]/g, '');
}

/** True when the invoice itself carries tax (posted while GST was on), so tax columns stay visible. */
export function invoiceHasTax(inv: { cgstTotal: string; sgstTotal: string; igstTotal: string }): boolean {
  return [inv.cgstTotal, inv.sgstTotal, inv.igstTotal].some((v) => num(v) !== 0);
}

/** Opening balances are stored as pseudo invoices with no items; the web app special-cases them. */
export function isOpeningBalanceNumber(n: string | null | undefined): boolean {
  return !!n && n.startsWith('OB/');
}
