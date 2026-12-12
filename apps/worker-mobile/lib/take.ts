/** Pure maths for "how many do I take from this box". No React, no network. */

const num = (s: string | number | null | undefined) => {
  const v = Number(s);
  return Number.isFinite(v) ? v : 0;
};

/** Most that can be taken: the lesser of what is left in the box and what the order still needs. */
export function maxTake(remaining: string | number, needed: string | number): number {
  return Math.max(0, Math.min(num(remaining), num(needed)));
}

/** Prisma stores quantities to four decimal places; the minimum positive quantity follows that precision. */
export const MIN_TAKE_QTY = 0.0001;
/** These codes are indivisible stock counts; custom/non-count units use the fractional increment below. */
const WHOLE_COUNT_UNITS = new Set(['PCS', 'PC', 'EA', 'EACH', 'SET', 'BOX', 'CTN', 'DOZ', 'PAIR']);
/** Hundredth-unit button steps suit common weight/volume quantities while typed input supports four places. */
const FRACTIONAL_QUANTITY_STEP = 0.01;

export function quantityStepForUnit(unitCode: string): number {
  return WHOLE_COUNT_UNITS.has(unitCode.trim().toUpperCase()) ? 1 : FRACTIONAL_QUANTITY_STEP;
}

/** Keep a take quantity positive, within the box/order limits, and at database precision. */
export function clampTake(value: number, max: number): number {
  if (!(max > 0)) return 0;
  if (!Number.isFinite(value)) return Math.min(1, max);
  if (value >= max) return max;
  return Number(Math.min(max, Math.max(Math.min(MIN_TAKE_QTY, max), value)).toFixed(4));
}

/** +/- quantity step; call sites choose a unit-aware increment. */
export const stepTake = (current: number, delta: 1 | -1, max: number, step = 1) => clampTake(current + delta * step, max);

/** Typed entry accepts fractional base-unit quantities; an empty field is "not entered yet" (null). */
export function parseTypedTake(text: string, max: number, step = 1): number | null {
  const cleaned = text.trim().replace(/,/g, '.').replace(/[^0-9.]/g, '');
  const point = cleaned.indexOf('.');
  const normalized = point < 0 ? cleaned : `${cleaned.slice(0, point + 1)}${cleaned.slice(point + 1).replace(/\./g, '')}`;
  if (!normalized || normalized === '.') return null;
  const value = Number(normalized);
  if (!Number.isFinite(value)) return null;
  if (step === 1 && !Number.isInteger(value)) return null;
  return value > 0 ? clampTake(value, max) : null;
}

/** Starting value for the take sheet: the server's suggestion when sane, else the largest allowed. */
export function initialTake(suggested: string | number | null | undefined, remaining: string | number, needed: string | number): number {
  const max = maxTake(remaining, needed);
  const s = num(suggested);
  return clampTake(s > 0 ? s : max, max);
}

/** Text for the quantity as sent to the API (no trailing zeros, no exponent). */
export const takeToApi = (n: number) => String(Number(n.toFixed(4)));
