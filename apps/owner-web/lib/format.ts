/**
 * Display helpers. Money arrives from the API as 4-place decimal strings; these
 * functions only format it for humans and never feed results back to the server.
 */

const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const plain2 = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// Quantities: up to 4 places because units like KG/MTR allow fractions; trailing zeros hidden
const qtyFmt = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 4 });

function toNum(v: string | number | null | undefined): number {
  if (v === null || v === undefined || v === '') return 0;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

/** ₹1,23,456.00 */
export function money(v: string | number | null | undefined): string {
  return inr.format(toNum(v));
}

/** 1,23,456.00 without the symbol (dense tables) */
export function amount(v: string | number | null | undefined): string {
  return plain2.format(toNum(v));
}

export function qty(v: string | number | null | undefined): string {
  return qtyFmt.format(toNum(v));
}

export function percent(v: string | number | null | undefined): string {
  return `${qtyFmt.format(toNum(v))}%`;
}

export function isNegative(v: string | null | undefined): boolean {
  return !!v && v.trim().startsWith('-') && toNum(v) !== 0;
}

export function isZero(v: string | null | undefined): boolean {
  return toNum(v) === 0;
}

const dateFmt = new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
const dateTimeFmt = new Intl.DateTimeFormat('en-IN', {
  day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata',
});

export function date(v: string | Date | null | undefined): string {
  if (!v) return '';
  const d = typeof v === 'string' ? new Date(v) : v;
  return Number.isNaN(d.getTime()) ? '' : dateFmt.format(d);
}

export function dateTime(v: string | Date | null | undefined): string {
  if (!v) return '';
  const d = typeof v === 'string' ? new Date(v) : v;
  return Number.isNaN(d.getTime()) ? '' : dateTimeFmt.format(d);
}

/** Today's date in India as YYYY-MM-DD, for <input type="date"> defaults. */
export function todayIso(): string {
  // en-CA formats as YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

export function firstOfMonthIso(): string {
  return `${todayIso().slice(0, 8)}01`;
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

function integerWords(n: bigint): string {
  if (n === 0n) return 'Zero';
  const CRORE = 10_000_000n;
  const parts: string[] = [];
  if (n >= CRORE) {
    // Amounts above 99 crore recurse, e.g. "One Hundred Crore"
    parts.push(`${integerWords(n / CRORE)} Crore`);
    n %= CRORE;
  }
  const lakh = Number(n / 100_000n);
  n %= 100_000n;
  const thousand = Number(n / 1000n);
  const rest = Number(n % 1000n);
  if (lakh) parts.push(`${below100(lakh)} Lakh`);
  if (thousand) parts.push(`${below100(thousand)} Thousand`);
  if (rest) parts.push(below1000(rest));
  return parts.join(' ');
}

/**
 * "Rupees One Lakh Twenty Three Thousand Four Hundred Fifty Six and Fifty Paise Only".
 * Works on the decimal string directly so large amounts never pass through floats.
 */
export function amountInWords(v: string | null | undefined): string {
  if (!v) return '';
  const s = v.trim().replace(/^-/, '');
  const [intPart = '0', fracPart = ''] = s.split('.');
  let rupees = BigInt(intPart || '0');
  // Round to 2 decimals using the third digit (half-up), matching how the figure is printed
  const frac4 = (fracPart + '0000').slice(0, 4);
  let paise = Number(frac4.slice(0, 2));
  if (Number(frac4[2]) >= 5) paise += 1;
  if (paise === 100) { rupees += 1n; paise = 0; }
  const words = `Rupees ${integerWords(rupees)}${paise ? ` and ${below100(paise)} Paise` : ''} Only`;
  return v.trim().startsWith('-') ? `Minus ${words}` : words;
}
