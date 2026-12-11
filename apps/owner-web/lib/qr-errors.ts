import { ApiError, errorMessage } from './api/client';

const num = (v: unknown) => (v === undefined || v === null ? '' : String(Number(v)));

/** Plain-language text for the sticker error codes the API returns, falling back to the server message. */
export function qrErrorText(e: unknown, unit?: string | null): string {
  if (!(e instanceof ApiError)) return errorMessage(e);
  const b = e.body as Record<string, unknown>;
  const u = unit ? ` ${unit}` : '';
  switch (e.code) {
    case 'UNKNOWN_QR':
      return 'This sticker is not registered. Use stickers printed from the Box stickers sheets.';
    case 'QR_ALREADY_USED':
      return `${e.message}${b.remainingQty !== undefined ? ` (${num(b.remainingQty)} left in it)` : ''}. Scan a blank sticker.`;
    case 'TAG_EXCEEDS_STOCK':
      return `Only ${num(b.unstickered)}${u} are in stock without a sticker, but this box is ${num(b.requested)}${u}. Lower the quantity, or switch to "New stock arrived" if the goods are new.`;
    case 'WRONG_ITEM':
      return `${e.message}. This box holds a different product; check you have the right box.`;
    case 'QR_NOT_BOUND':
      return 'This sticker is still blank. Receive or label the stock first (Receive or label stock).';
    case 'QR_VOID':
      return 'This sticker was voided. Use its replacement sticker.';
    case 'QR_EMPTY':
      return 'This box is empty.';
    case 'STICKER_SHORT':
      return `Only ${num(b.remaining)} left in this box.`;
    case 'OVER_PICK':
      return `Only ${num(b.remaining)} more needed for this line.`;
    case 'ALREADY_COMPLETE':
      return `${e.message}.`;
    case 'NEEDS_STICKER':
      return e.message;
    case 'UNKNOWN_CODE':
      return 'This code is not a sticker or a product code.';
    default:
      return errorMessage(e);
  }
}
