import { translate, type Lang } from './i18n';

/** "12 min ago", "3 h ago", "2 d ago" (or the same in Hindi). */
export function ago(iso: string, now: number = Date.now(), lang: Lang = 'en'): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return translate(lang, 'time.now');
  const m = Math.floor(s / 60);
  if (m < 60) return translate(lang, 'time.min', { n: m });
  const h = Math.floor(m / 60);
  if (h < 24) return translate(lang, 'time.hour', { n: h });
  return translate(lang, 'time.day', { n: Math.floor(h / 24) });
}

export function dateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The last digits of an order number are what people say out loud ("order 42"), so they are printed huge. SO/25-26/00042 -> 42. */
export const shortNumber = (n: string) => (/(\d+)\D*$/.exec(n)?.[1] ?? n).replace(/^0+(?=\d)/, '');
