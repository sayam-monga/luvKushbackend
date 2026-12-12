/**
 * Box sticker codes.
 *
 * New stickers look like WQ-000124-K7M3QX: a running serial people can read out ("box 124")
 * plus 6 random characters. The random part makes a guessed or home-printed code almost
 * certainly invalid (about 1 in a billion per try), because the server only accepts codes it
 * registered. Older stickers (WQ-000123, serial only) stay valid.
 *
 * The random part uses Crockford base32 (no I, L, O, U), so it survives being typed by hand.
 */
export const STICKER_PREFIX = 'WQ-';
export const STICKER_SERIAL_DIGITS = 6;
export const STICKER_TOKEN_LENGTH = 6;
export const STICKER_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

const CODE_RE = /WQ-(\d{6,})(?:-([0-9A-HJKMNP-TV-Z]{6}))?(?![0-9A-Z])/i;

/** Builds a sticker code from its serial and random token. */
export function formatStickerCode(serial: number, token: string): string {
  return `${STICKER_PREFIX}${String(serial).padStart(STICKER_SERIAL_DIGITS, '0')}-${token}`;
}

/** Random token for a new sticker. `randomBytes` must be cryptographically secure. */
export function stickerToken(randomBytes: (n: number) => Uint8Array): string {
  const bytes = randomBytes(STICKER_TOKEN_LENGTH);
  let out = '';
  // 256 is a multiple of 32, so modulo keeps every character equally likely
  for (const b of bytes) out += STICKER_ALPHABET[b % STICKER_ALPHABET.length];
  return out;
}

/**
 * Pulls a sticker code out of whatever a scanner returned (a URL, extra text, lower case).
 * Returns the trimmed input untouched when no sticker code is found, so product barcodes still pass through.
 * Typed look-alikes in the token are corrected: O -> 0, I/L -> 1.
 */
export function parseStickerCode(raw: string): string {
  const t = raw.trim();
  const cleaned = t.replace(/(WQ-\d{6,}-)([0-9A-Z]{6})/i, (_, head: string, token: string) => head + token.toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1'));
  const m = CODE_RE.exec(cleaned);
  if (!m) return t;
  return m[2] ? `${STICKER_PREFIX}${m[1]}-${m[2].toUpperCase()}` : `${STICKER_PREFIX}${m[1]}`;
}

export function looksLikeSticker(raw: string): boolean {
  return CODE_RE.test(raw);
}

/** Serial number of a sticker code, for sorting and for "box 124" style labels. NaN if not a sticker. */
export function stickerSerial(code: string): number {
  const m = CODE_RE.exec(code);
  return m ? Number(m[1]) : Number.NaN;
}
