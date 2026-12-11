import { clampTake, initialTake, maxTake, parseTypedTake, stepTake, takeToApi } from '../lib/take';

describe('take quantity', () => {
  it('max is the lesser of what is left in the box and what the order needs', () => {
    expect(maxTake('50.0000', '15.0000')).toBe(15);
    expect(maxTake('10', '15')).toBe(10);
    expect(maxTake('0', '15')).toBe(0);
    expect(maxTake('abc', '15')).toBe(0);
  });
  it('clamps into [1, max] and allows exactly max', () => {
    expect(clampTake(0, 15)).toBe(1);
    expect(clampTake(-4, 15)).toBe(1);
    expect(clampTake(7.9, 15)).toBe(7);
    expect(clampTake(15, 15)).toBe(15);
    expect(clampTake(99, 15)).toBe(15);
    expect(clampTake(99, 12.5)).toBe(12.5);
    expect(clampTake(NaN, 15)).toBe(1);
    expect(clampTake(5, 0)).toBe(0);
    expect(clampTake(5, 0.5)).toBe(0.5);
  });
  it('+/- steps stay inside the bounds', () => {
    expect(stepTake(1, -1, 15)).toBe(1);
    expect(stepTake(15, 1, 15)).toBe(15);
    expect(stepTake(14, 1, 15)).toBe(15);
    expect(stepTake(5, -1, 15)).toBe(4);
  });
  it('typed entry keeps digits only; empty is null; too big is clamped', () => {
    expect(parseTypedTake('', 15)).toBeNull();
    expect(parseTypedTake('abc', 15)).toBeNull();
    expect(parseTypedTake('1a2', 15)).toBe(12);
    expect(parseTypedTake('400', 15)).toBe(15);
    expect(parseTypedTake('0', 15)).toBe(1);
  });
  it('starts at the server suggestion, never above the allowed maximum', () => {
    expect(initialTake('15.0000', '50.0000', '15.0000')).toBe(15);
    expect(initialTake('10', '10', '15')).toBe(10);
    expect(initialTake('40', '10', '15')).toBe(10);
    expect(initialTake(null, '50', '15')).toBe(15);
    expect(initialTake('0', '8', '15')).toBe(8);
  });
  it('formats the API quantity without noise', () => {
    expect(takeToApi(15)).toBe('15');
    expect(takeToApi(12.5)).toBe('12.5');
  });
});
