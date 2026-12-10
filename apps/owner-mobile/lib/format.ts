/**
 * Display helpers. Money arrives from the API as decimal strings; these functions only
 * format it for people and never feed results back to the server.
 *
 * Implemented by hand (no Intl) because Hermes Intl support differs by platform and
 * version, and en-IN grouping (12,34,567) is not reliably available.
 */

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000; // India has no daylight saving, so a fixed offset is exact

/** Groups an integer digit string the Indian way: last three digits, then pairs. */
export function groupIndian(digits: string): string {
  if (digits.length <= 3) return digits;
  const last3 = digits.slice(-3);
  const rest = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${rest},${last3}`;
}

/** Normalises a string/number into { negative, int, frac } without going through floats for strings. */
function parseDecimal(v: string | number | null | undefined): { negative: boolean; int: string; frac: string } {
  if (v === null || v === undefined || v === '') return { negative: false, int: '0', frac: '' };
  let s = typeof v === 'number' ? (Number.isFinite(v) ? v.toFixed(4) : '0') : v.trim();
  if (!/^-?\d*\.?\d*$/.test(s) || s === '' || s === '-' || s === '.') return { negative: false, int: '0', frac: '' };
  const negative = s.startsWith('-');
  if (negative) s = s.slice(1);
  const [i = '0', f = ''] = s.split('.');
  return { negative, int: i.replace(/^0+(?=\d)/, '') || '0', frac: f };
}

/** Rounds half-up to `places` decimals on the digit string and returns [int, frac]. */
function roundDecimal(int: string, frac: string, places: number): [string, string] {
  const padded = (frac + '0'.repeat(places + 1)).slice(0, places + 1);
  const keep = padded.slice(0, places);
  const roundUp = Number(padded[places]) >= 5;
  let digits = int + keep;
  if (roundUp) {
    const arr = digits.split('');
    let i = arr.length - 1;
    while (i >= 0) {
      if (arr[i] === '9') { arr[i] = '0'; i -= 1; } else { arr[i] = String(Number(arr[i]) + 1); break; }
    }
    digits = (i < 0 ? '1' : '') + arr.join('');
  }
  const intLen = digits.length - places;
  return [digits.slice(0, intLen) || '0', digits.slice(intLen)];
}

function formatFixed(v: string | number | null | undefined, places: number): { negative: boolean; text: string } {
  const p = parseDecimal(v);
  const [i, f] = roundDecimal(p.int, p.frac, places);
  const isZero = /^0*$/.test(i) && /^0*$/.test(f);
  return { negative: p.negative && !isZero, text: places ? `${groupIndian(i.replace(/^0+(?=\d)/, '') || '0')}.${f}` : groupIndian(i) };
}

/** ₹1,23,456.00 (negative: -₹1,234.00) */
export function money(v: string | number | null | undefined): string {
  const r = formatFixed(v, 2);
  return `${r.negative ? '-' : ''}₹${r.text}`;
}

/** 1,23,456.00 without the symbol, for dense lists. */
export function amount(v: string | number | null | undefined): string {
  const r = formatFixed(v, 2);
  return `${r.negative ? '-' : ''}${r.text}`;
}

/** Quantities: up to 4 places, trailing zeros hidden. */
export function qty(v: string | number | null | undefined): string {
  const p = parseDecimal(v);
  const [i, f] = roundDecimal(p.int, p.frac, 4);
  const frac = f.replace(/0+$/, '');
  const neg = p.negative && (Number(i) !== 0 || frac !== '');
  return `${neg ? '-' : ''}${groupIndian(i)}${frac ? `.${frac}` : ''}`;
}

export function percent(v: string | number | null | undefined): string {
  return `${qty(v)}%`;
}

/** Plain number from a decimal string, for comparisons only (never for authoritative totals). */
export function num(v: string | number | null | undefined): number {
  if (v === null || v === undefined || v === '') return 0;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

export const isZero = (v: string | number | null | undefined) => num(v) === 0;

// ───────────── Dates (India time) ─────────────

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number) => String(n).padStart(2, '0');

function toIst(d: Date): Date {
  return new Date(d.getTime() + IST_OFFSET_MS);
}

function parseDate(v: string | Date | null | undefined): Date | null {
  if (!v) return null;
  const d = typeof v === 'string' ? new Date(v) : v;
  return Number.isNaN(d.getTime()) ? null : d;
}

/** 10 Dec 2026 */
export function date(v: string | Date | null | undefined): string {
  const d = parseDate(v);
  if (!d) return '';
  const i = toIst(d);
  return `${pad(i.getUTCDate())} ${MONTHS[i.getUTCMonth()]} ${i.getUTCFullYear()}`;
}

/** 10 Dec 2026, 02:35 PM */
export function dateTime(v: string | Date | null | undefined): string {
  const d = parseDate(v);
  if (!d) return '';
  const i = toIst(d);
  const h = i.getUTCHours();
  return `${date(d)}, ${pad(h % 12 || 12)}:${pad(i.getUTCMinutes())} ${h < 12 ? 'AM' : 'PM'}`;
}

/** Today's date in India as YYYY-MM-DD. */
export function todayIso(now: Date = new Date()): string {
  const i = toIst(now);
  return `${i.getUTCFullYear()}-${pad(i.getUTCMonth() + 1)}-${pad(i.getUTCDate())}`;
}

export function firstOfMonthIso(now: Date = new Date()): string {
  return `${todayIso(now).slice(0, 8)}01`;
}

/** YYYY-MM-DD for `days` before today (India). */
export function daysAgoIso(days: number, now: Date = new Date()): string {
  return todayIso(new Date(now.getTime() - days * 86_400_000));
}

export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** True for a real calendar date written as YYYY-MM-DD. */
export function isValidIsoDate(s: string): boolean {
  if (!ISO_DATE.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

export const METHOD_LABELS: Record<string, string> = {
  CASH: 'Cash',
  CHEQUE: 'Cheque',
  UPI: 'UPI',
  BANK_TRANSFER: 'Bank transfer',
  OTHER: 'Other',
};

// ───────────── Amount in words (Indian system: thousand, lakh, crore) ─────────────

const ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
  'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function below100(n: number): string {
  if (n < 20) return ONES[n];
  return `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`;
}

function below1000(n: number): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  return [h ? `${ONES[h]} Hundred` : '', r ? below100(r) : ''].filter(Boolean).join(' ');
}

/** Works on the digit string so there is no BigInt (Hermes) and no float precision loss. */
function integerWords(digits: string): string {
  const clean = digits.replace(/^0+(?=\d)/, '') || '0';
  if (clean === '0') return 'Zero';
  const parts: string[] = [];
  let low = clean;
  if (clean.length > 7) {
    // Everything above the crore place recurses, e.g. "One Hundred Crore"
    parts.push(`${integerWords(clean.slice(0, -7))} Crore`);
    low = clean.slice(-7);
  }
  const n = Number(low);
  const lakh = Math.floor(n / 100_000);
  const thousand = Math.floor((n % 100_000) / 1000);
  const rest = n % 1000;
  if (lakh) parts.push(`${below100(lakh)} Lakh`);
  if (thousand) parts.push(`${below100(thousand)} Thousand`);
  if (rest) parts.push(below1000(rest));
  return parts.join(' ');
}

/** "Rupees One Lakh Twenty Three Thousand Four Hundred Fifty Six and Fifty Paise Only" */
export function amountInWords(v: string | number | null | undefined): string {
  if (v === null || v === undefined || v === '') return '';
  const p = parseDecimal(v);
  const [i, f] = roundDecimal(p.int, p.frac, 2);
  const paise = Number(f);
  const rupeesZero = /^0*$/.test(i);
  if (rupeesZero && paise === 0) return 'Rupees Zero Only';
  const words = `Rupees ${integerWords(i)}${paise ? ` and ${below100(paise)} Paise` : ''} Only`;
  return p.negative ? `Minus ${words}` : words;
}
