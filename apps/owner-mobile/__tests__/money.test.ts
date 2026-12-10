import { balanceAfterPayment, balanceTone, cleanAmountInput, DECIMAL_INPUT, estimateLine, estimateTotals, invoiceHasTax, isOpeningBalanceNumber, MONEY_INPUT } from '../lib/money';

const line = { quantity: '10', unitPrice: '100', discountPercent: '10', taxRate: '18' };

describe('estimates', () => {
  it('applies discount, then tax when GST is on', () => {
    const e = estimateLine(line, true);
    expect(e.taxable).toBeCloseTo(900);
    expect(e.tax).toBeCloseTo(162);
    expect(e.total).toBeCloseTo(1062);
  });

  it('ignores the tax rate when GST is off', () => {
    const e = estimateLine(line, false);
    expect(e.tax).toBe(0);
    expect(e.total).toBeCloseTo(900);
  });

  it('treats blank or junk fields as zero instead of NaN', () => {
    const e = estimateLine({ quantity: '', unitPrice: 'x', discountPercent: '', taxRate: '' }, true);
    expect(e).toEqual({ taxable: 0, tax: 0, total: 0 });
  });

  it('sums several lines', () => {
    const t = estimateTotals([line, { quantity: '2', unitPrice: '50', discountPercent: '0', taxRate: '5' }], true);
    expect(t.taxable).toBeCloseTo(1000);
    expect(t.tax).toBeCloseTo(167);
    expect(t.total).toBeCloseTo(1167);
  });
});

describe('balances', () => {
  it('reads positive as owes, negative as advance, tiny as settled', () => {
    expect(balanceTone('1500.0000')).toBe('owes');
    expect(balanceTone('-20')).toBe('advance');
    expect(balanceTone('0.0000')).toBe('zero');
    expect(balanceTone('0.004')).toBe('zero');
    expect(balanceTone(null)).toBe('zero');
  });

  it('estimates the balance after a payment without float dust', () => {
    expect(balanceAfterPayment('1000.10', 0.1)).toBe(1000);
    expect(balanceAfterPayment('500', 800)).toBe(-300); // becomes an advance
    expect(balanceAfterPayment(null, 0)).toBe(0);
  });
});

describe('input patterns', () => {
  it('accepts money with up to 2 decimals', () => {
    expect(MONEY_INPUT.test('5000')).toBe(true);
    expect(MONEY_INPUT.test('5000.5')).toBe(true);
    expect(MONEY_INPUT.test('5000.555')).toBe(false);
    expect(MONEY_INPUT.test('-5')).toBe(false);
    expect(MONEY_INPUT.test('')).toBe(false);
  });
  it('accepts quantities with up to 4 decimals', () => {
    expect(DECIMAL_INPUT.test('2.5')).toBe(true);
    expect(DECIMAL_INPUT.test('2.12345')).toBe(false);
  });
  it('strips rupee signs, commas and spaces', () => {
    expect(cleanAmountInput('₹ 1,23,456.50')).toBe('123456.50');
  });
});

describe('invoice helpers', () => {
  it('detects tax on an old invoice', () => {
    expect(invoiceHasTax({ cgstTotal: '0.0000', sgstTotal: '0.0000', igstTotal: '0.0000' })).toBe(false);
    expect(invoiceHasTax({ cgstTotal: '9.0000', sgstTotal: '9.0000', igstTotal: '0.0000' })).toBe(true);
    expect(invoiceHasTax({ cgstTotal: '0', sgstTotal: '0', igstTotal: '18' })).toBe(true);
  });
  it('recognises opening balance numbers', () => {
    expect(isOpeningBalanceNumber('OB/2026-27/00001')).toBe(true);
    expect(isOpeningBalanceNumber('INV/2026-27/00001')).toBe(false);
    expect(isOpeningBalanceNumber(null)).toBe(false);
  });
});
