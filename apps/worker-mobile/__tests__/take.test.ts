import { clampTake, initialTake, maxTake, MIN_TAKE_QTY, parseTypedTake, quantityStepForUnit, stepTake, takeToApi } from '../lib/take';

describe('take quantity', () => {
  it('max is the lesser of what is left in the box and what the order needs', () => {
    expect(maxTake('50.0000', '15.0000')).toBe(15);
    expect(maxTake('10', '15')).toBe(10);
    expect(maxTake('0', '15')).toBe(0);
    expect(maxTake('abc', '15')).toBe(0);
  });
  it('clamps fractional quantities into the positive [min, max] range', () => {
    expect(clampTake(0, 15)).toBe(MIN_TAKE_QTY);
    expect(clampTake(-4, 15)).toBe(MIN_TAKE_QTY);
    expect(clampTake(7.9, 15)).toBe(7.9);
    expect(clampTake(15, 15)).toBe(15);
    expect(clampTake(99, 15)).toBe(15);
    expect(clampTake(99, 12.5)).toBe(12.5);
    expect(clampTake(NaN, 15)).toBe(1);
    expect(clampTake(5, 0)).toBe(0);
    expect(clampTake(5, 0.5)).toBe(0.5);
  });
  it('+/- steps stay inside the bounds', () => {
    expect(stepTake(1, -1, 15)).toBe(MIN_TAKE_QTY);
    expect(stepTake(15, 1, 15)).toBe(15);
    expect(stepTake(14, 1, 15)).toBe(15);
    expect(stepTake(5, -1, 15)).toBe(4);
    expect(stepTake(0.5, -1, 1, 0.01)).toBe(0.49);
    expect(stepTake(0.99, 1, 1, 0.01)).toBe(1);
  });
  it('typed entry preserves decimals; empty or zero is null; too big is clamped', () => {
    expect(parseTypedTake('', 15)).toBeNull();
    expect(parseTypedTake('abc', 15)).toBeNull();
    expect(parseTypedTake('1a2', 15)).toBe(12);
    expect(parseTypedTake('0.75', 15, 0.01)).toBe(0.75);
    expect(parseTypedTake('1.23456', 15, 0.01)).toBe(1.2346);
    expect(parseTypedTake('0.75', 15, 1)).toBeNull();
    expect(parseTypedTake('0', 15)).toBeNull();
    expect(parseTypedTake('400', 15)).toBe(15);
  });
  it('uses whole-item steps for count units and hundredths for other units', () => {
    expect(quantityStepForUnit('PCS')).toBe(1);
    expect(quantityStepForUnit('SET')).toBe(1);
    expect(quantityStepForUnit('kg')).toBe(0.01);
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
    expect(takeToApi(0.125)).toBe('0.125');
  });
});
