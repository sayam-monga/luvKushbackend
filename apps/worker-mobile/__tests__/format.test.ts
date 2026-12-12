import { shortNumber } from '../lib/format';

describe('shortNumber', () => {
  it('keeps the last run of digits without leading zeros', () => {
    expect(shortNumber('SO/25-26/00042')).toBe('42');
    expect(shortNumber('ORD-0007')).toBe('7');
    expect(shortNumber('ORD-0000')).toBe('0');
    expect(shortNumber('ABC')).toBe('ABC');
  });
});
