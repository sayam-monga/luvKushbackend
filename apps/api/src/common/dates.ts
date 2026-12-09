/**
 * Business dates are calendar days in India (IST, UTC+5:30, no DST), stored as
 * Postgres DATE. Internally a business date is a JS Date at 00:00 UTC of that day.
 */
const IST_OFFSET_MS = 330 * 60 * 1000; // +05:30

export function toBusinessDate(d: Date = new Date()): Date {
  // A bare "YYYY-MM-DD" parses to 00:00 UTC and must stay on that day
  const isMidnightUtc = d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0;
  const shifted = isMidnightUtc ? d : new Date(d.getTime() + IST_OFFSET_MS);
  return new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()));
}

export const today = () => toBusinessDate(new Date());

export const addDays = (d: Date, days: number) => new Date(d.getTime() + days * 86_400_000);

export const daysBetween = (from: Date, to: Date) => Math.round((to.getTime() - from.getTime()) / 86_400_000);

export const isoDate = (d: Date) => d.toISOString().slice(0, 10);

/** Indian financial year label, April to March: 2026-12-09 → "2026-27". */
export function financialYear(d: Date): string {
  const y = d.getUTCFullYear();
  const start = d.getUTCMonth() >= 3 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

export const monthStart = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
