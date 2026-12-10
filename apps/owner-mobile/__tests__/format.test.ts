import { amount, amountInWords, date, dateTime, daysAgoIso, firstOfMonthIso, groupIndian, isValidIsoDate, money, qty, todayIso } from '../lib/format';

describe('money (Indian rupee formatting)', () => {
  it('groups lakhs and crores the Indian way', () => {
    expect(money('123456')).toBe('₹1,23,456.00');
    expect(money('1234567.5')).toBe('₹12,34,567.50');
    expect(money('123456789')).toBe('₹12,34,56,789.00');
    expect(money('999')).toBe('₹999.00');
    expect(money('1000')).toBe('₹1,000.00');
    expect(money('100000')).toBe('₹1,00,000.00');
  });

  it('handles the 4-place decimal strings the API sends', () => {
    expect(money('1234.5000')).toBe('₹1,234.50');
    expect(money('0.0000')).toBe('₹0.00');
    expect(money('10.0050')).toBe('₹10.01'); // half-up on the third decimal
    expect(money('10.0049')).toBe('₹10.00');
  });

  it('carries rounding across digits', () => {
    expect(money('99999.999')).toBe('₹1,00,000.00');
    expect(money('9.995')).toBe('₹10.00');
  });

  it('formats negatives and avoids a negative zero', () => {
    expect(money('-1500.5')).toBe('-₹1,500.50');
    expect(money('-0.001')).toBe('₹0.00');
    expect(money(-2500)).toBe('-₹2,500.00');
  });

  it('is safe on empty and junk input', () => {
    expect(money(null)).toBe('₹0.00');
    expect(money(undefined)).toBe('₹0.00');
    expect(money('')).toBe('₹0.00');
    expect(money('abc')).toBe('₹0.00');
    expect(money(NaN)).toBe('₹0.00');
  });

  it('does not lose precision on very large strings (no float round trip)', () => {
    expect(money('12345678901234567.89')).toBe('₹12,34,56,78,90,12,34,567.89');
  });

  it('formats numbers like strings', () => {
    expect(money(1234567.891)).toBe('₹12,34,567.89');
  });

  it('amount() omits the symbol', () => {
    expect(amount('123456.5')).toBe('1,23,456.50');
  });

  it('groupIndian handles short strings', () => {
    expect(groupIndian('5')).toBe('5');
    expect(groupIndian('12345')).toBe('12,345');
  });
});

describe('qty', () => {
  it('hides trailing zeros and keeps up to four places', () => {
    expect(qty('12.0000')).toBe('12');
    expect(qty('12.5000')).toBe('12.5');
    expect(qty('0.12345')).toBe('0.1235');
    expect(qty('1500')).toBe('1,500');
    expect(qty('-5')).toBe('-5');
    expect(qty(null)).toBe('0');
  });
});

describe('amountInWords', () => {
  it('writes rupees and paise in the Indian system', () => {
    expect(amountInWords('123456.50')).toBe('Rupees One Lakh Twenty Three Thousand Four Hundred Fifty Six and Fifty Paise Only');
    expect(amountInWords('1000')).toBe('Rupees One Thousand Only');
    expect(amountInWords('21.05')).toBe('Rupees Twenty One and Five Paise Only');
    expect(amountInWords('10000000')).toBe('Rupees One Crore Only');
    expect(amountInWords('250000')).toBe('Rupees Two Lakh Fifty Thousand Only');
  });

  it('recurses above 99 crore without BigInt', () => {
    expect(amountInWords('1000000000')).toBe('Rupees One Hundred Crore Only');
    expect(amountInWords('1234567890')).toBe('Rupees One Hundred Twenty Three Crore Forty Five Lakh Sixty Seven Thousand Eight Hundred Ninety Only');
  });

  it('rounds paise half-up and carries into rupees', () => {
    expect(amountInWords('99.999')).toBe('Rupees One Hundred Only');
    expect(amountInWords('0.5')).toBe('Rupees Zero and Fifty Paise Only');
  });

  it('handles zero, negatives and blanks', () => {
    expect(amountInWords('0')).toBe('Rupees Zero Only');
    expect(amountInWords('-100')).toBe('Minus Rupees One Hundred Only');
    expect(amountInWords('')).toBe('');
    expect(amountInWords(null)).toBe('');
  });
});

describe('dates (India time)', () => {
  it('formats a date without Intl', () => {
    expect(date('2026-12-10T00:00:00.000Z')).toBe('10 Dec 2026');
    expect(date('')).toBe('');
    expect(date('garbage')).toBe('');
  });

  it('moves late-evening UTC into the next India day', () => {
    // 20:00 UTC on 9 Dec is 01:30 IST on 10 Dec
    expect(date('2026-12-09T20:00:00.000Z')).toBe('10 Dec 2026');
    expect(todayIso(new Date('2026-12-09T20:00:00.000Z'))).toBe('2026-12-10');
  });

  it('formats time with AM/PM', () => {
    expect(dateTime('2026-12-10T09:05:00.000Z')).toBe('10 Dec 2026, 02:35 PM');
    expect(dateTime('2026-12-10T18:30:00.000Z')).toBe('11 Dec 2026, 12:00 AM');
  });

  it('computes month start and days ago', () => {
    const now = new Date('2026-12-10T06:00:00.000Z');
    expect(firstOfMonthIso(now)).toBe('2026-12-01');
    expect(daysAgoIso(30, now)).toBe('2026-11-10');
  });

  it('validates calendar dates', () => {
    expect(isValidIsoDate('2026-02-28')).toBe(true);
    expect(isValidIsoDate('2026-02-30')).toBe(false);
    expect(isValidIsoDate('2026-2-3')).toBe(false);
    expect(isValidIsoDate('')).toBe(false);
  });
});
