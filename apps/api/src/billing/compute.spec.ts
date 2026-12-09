import { Prisma } from '@prisma/client';
import { computeInvoice, isInterState } from './compute';

const D = (v: string | number) => new Prisma.Decimal(v);
const line = (q: string, p: string, d = '0', t = '18') => ({ quantity: D(q), unitPrice: D(p), discountPercent: D(d), taxRate: D(t) });

describe('computeInvoice', () => {
  it('splits intra-state GST into CGST + SGST', () => {
    const r = computeInvoice([line('2', '500')], false); // 1000 taxable, 18%
    expect(r.taxableTotal.toFixed(2)).toBe('1000.00');
    expect(r.cgstTotal.toFixed(2)).toBe('90.00');
    expect(r.sgstTotal.toFixed(2)).toBe('90.00');
    expect(r.igstTotal.toFixed(2)).toBe('0.00');
    expect(r.grandTotal.toFixed(2)).toBe('1180.00');
    expect(r.roundOff.toFixed(2)).toBe('0.00');
  });

  it('uses IGST for inter-state supply', () => {
    const r = computeInvoice([line('2', '500')], true);
    expect(r.igstTotal.toFixed(2)).toBe('180.00');
    expect(r.cgstTotal.isZero() && r.sgstTotal.isZero()).toBe(true);
  });

  it('applies line discount before tax and rounds the grand total to the rupee', () => {
    // 3 × 12.35 = 37.05; 5% disc = 1.8525 → 1.85; taxable 35.20; CGST/SGST 9% = 3.168 → 3.17 each
    const r = computeInvoice([line('3', '12.35', '5')], false);
    expect(r.discountTotal.toFixed(2)).toBe('1.85');
    expect(r.taxableTotal.toFixed(2)).toBe('35.20');
    expect(r.cgstTotal.toFixed(2)).toBe('3.17');
    expect(r.grandTotal.toFixed(2)).toBe('42.00'); // 41.54 → 42
    expect(r.roundOff.toFixed(2)).toBe('0.46');
  });

  it('round-off can be negative', () => {
    const r = computeInvoice([line('1', '10.30', '0', '0')], false);
    expect(r.grandTotal.toFixed(2)).toBe('10.00');
    expect(r.roundOff.toFixed(2)).toBe('-0.30');
  });

  it('totals always reconcile: taxable + taxes + roundOff = grand total', () => {
    const r = computeInvoice([line('7', '33.33', '2.5', '12'), line('1.5', '999.99', '0', '28'), line('11', '0.07', '0', '5')], false);
    expect(r.taxableTotal.add(r.cgstTotal).add(r.sgstTotal).add(r.igstTotal).add(r.roundOff).equals(r.grandTotal)).toBe(true);
    expect(r.lines.reduce((s, l) => s.add(l.lineTotal), D(0)).add(r.roundOff).equals(r.grandTotal)).toBe(true);
  });

  it('decides place of supply by state codes', () => {
    expect(isInterState('07', '07')).toBe(false);
    expect(isInterState('07', '09')).toBe(true);
    expect(isInterState(null, '09')).toBe(false);
  });
});

describe('decimal sign semantics (regression)', () => {
  it('zero is NOT greater than zero, though decimal.js calls it positive', () => {
    // decimal.js isPositive() returns true for 0; we must use greaterThan(0). Caused ₹0 allocations.
    expect(new Prisma.Decimal(0).isPositive()).toBe(true);
    expect(new Prisma.Decimal(0).greaterThan(0)).toBe(false);
  });
});
