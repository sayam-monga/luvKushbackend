/** Pure maths for "how many do I take from this box". No React, no network. */

const num = (s: string | number | null | undefined) => {
  const v = Number(s);
  return Number.isFinite(v) ? v : 0;
};

/** Most that can be taken: the lesser of what is left in the box and what the order still needs. */
export function maxTake(remaining: string | number, needed: string | number): number {
  return Math.max(0, Math.min(num(remaining), num(needed)));
}

/**
 * Keep a take quantity inside [1, max]. Whole numbers only, except that the maximum itself is always
 * allowed (a box with 12.5 left can give exactly 12.5). Zero when nothing can be taken.
 */
export function clampTake(value: number, max: number): number {
  if (!(max > 0)) return 0;
  if (!Number.isFinite(value)) return Math.min(1, max);
  if (value >= max) return max;
  return Math.max(Math.min(1, max), Math.floor(value));
}

/** + / - button: one step, never outside the bounds. */
export const stepTake = (current: number, delta: 1 | -1, max: number) => clampTake(current + delta, max);

/** Typed entry: digits only; an empty field is "not entered yet" (null), anything else is clamped. */
export function parseTypedTake(text: string, max: number): number | null {
  const digits = text.replace(/[^0-9]/g, '');
  if (!digits) return null;
  return clampTake(Number(digits), max);
}

/** Starting value for the take sheet: the server's suggestion when sane, else the largest allowed. */
export function initialTake(suggested: string | number | null | undefined, remaining: string | number, needed: string | number): number {
  const max = maxTake(remaining, needed);
  const s = num(suggested);
  return clampTake(s > 0 ? s : max, max);
}

/** Text for the quantity as sent to the API (no trailing zeros, no exponent). */
export const takeToApi = (n: number) => String(Number(n.toFixed(4)));
