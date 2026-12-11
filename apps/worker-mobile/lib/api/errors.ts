/** Pure error types and message mapping (no React Native imports, unit-testable). */

export interface ApiErrorBody {
  statusCode?: number; code?: string; message?: string | string[];
  issues?: { path: string | (string | number)[]; message: string }[];
  requestId?: string; missing?: string[]; [k: string]: unknown;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId?: string;
  readonly body: ApiErrorBody;
  constructor(status: number, body: ApiErrorBody) {
    const msg = Array.isArray(body.message) ? body.message.join('; ') : body.message;
    super(msg || `Request failed (${status})`);
    this.name = 'ApiError';
    this.status = status;
    this.code = body.code ?? (status === 400 && body.issues ? 'VALIDATION_FAILED' : `HTTP_${status}`);
    this.requestId = body.requestId;
    this.body = body;
  }
  get isClientError() { return this.status >= 400 && this.status < 500; }
}

export interface OpenLine { itemId: string; sku: string; description: string; needed: string; unit: string }

/** Plain-language text for known packing/stock codes; anything else falls back to the server message. */
const FRIENDLY: Record<string, string> = {
  NETWORK_ERROR: 'Cannot reach the server. Check the Wi-Fi and try again.',
  SESSION_EXPIRED: 'Signed out. Please sign in again.',
  REFRESH_TOKEN_REUSED: 'Signed out for security. Please sign in again.',
  ALREADY_COMPLETE: 'That item is already fully packed.',
  UNKNOWN_CODE: 'This label does not match any product.',
  NOTHING_PACKED: 'Nothing has been packed yet. Ask the owner to cancel this order.',
  NOT_YOUR_ORDER: 'Someone else is packing this order.',
  ORDER_NOT_PACKABLE: 'This order can no longer be packed.',
  ORDER_NOT_BEING_PACKED: 'Packing is not active for this order. Start packing first.',
  UNKNOWN_QR: 'This sticker is not registered. Use stickers from the printed sheets.',
  QR_NOT_BOUND: 'Sticker not linked to a product yet. Receive the box first.',
  QR_VOID: 'This sticker was voided. Use its replacement.',
  QR_EMPTY: 'This box is empty.',
  QR_ALREADY_VOID: 'This sticker is already voided.',
  NEEDS_STICKER: 'Loose stock is used up. Scan the box sticker.',
  PRODUCT_INACTIVE: 'This product is switched off. Ask the manager.',
  NOTHING_TO_REPLACE: 'This sticker is blank, so there is nothing to move. Just throw it away.',
  REPLACEMENT_NOT_BLANK: 'The new sticker is already in use. Take a fresh blank one.',
  PICK_NOT_FOUND: 'That scan is not on this order any more.',
  IDEMPOTENCY_KEY_REUSED: 'This was already submitted with different details. Go back and try again.',
};

const whole = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? String(Number.isInteger(n) ? n : Number(n.toFixed(4))) : null; };

/** Messages that need numbers from the error body (STICKER_SHORT / OVER_PICK `remaining`, QR_ALREADY_USED product). */
export function bodyAwareMessage(code: string, serverMessage: string, body: ApiErrorBody): string | null {
  const remaining = whole(body.remaining);
  if (code === 'STICKER_SHORT') return remaining !== null ? `Only ${remaining} left in this box.` : 'Not enough left in this box.';
  if (code === 'OVER_PICK' && remaining !== null) return `Only ${remaining} more needed.`;
  if (code === 'QR_ALREADY_USED') {
    if (body.status === 'VOID') return 'This sticker was voided. Take a fresh blank one.';
    const name = typeof body.productName === 'string' ? body.productName : null;
    const left = whole(body.remainingQty);
    if (name) return `This sticker is already on ${name}${left !== null ? `, ${left} left in the box` : ''}. Take a fresh blank one.`;
    return 'This sticker is already in use. Take a fresh blank one.';
  }
  return null;
}

/** INCOMPLETE_ORDER carries `open[]` at the top level of the body (BusinessRuleException spreads details). */
export function openLinesFromError(err: unknown): OpenLine[] {
  if (!(err instanceof ApiError)) return [];
  const b = err.body as { open?: OpenLine[]; details?: { open?: OpenLine[] } };
  return b.open ?? b.details?.open ?? [];
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === 'PERMISSION_DENIED') return 'You do not have permission to do this.';
    if (err.code === 'ORDER_BEING_PACKED') {
      const who = typeof err.body.picker === 'string' ? err.body.picker : 'Someone';
      return `${who} is already packing this order.`;
    }
    if (err.code === 'INCOMPLETE_ORDER') {
      const open = openLinesFromError(err);
      return open.length ? `Not finished: ${open.length} line${open.length === 1 ? '' : 's'} still open.` : err.message;
    }
    const aware = bodyAwareMessage(err.code, err.message, err.body);
    if (aware) return aware;
    if (err.code === 'WRONG_ITEM' || err.code === 'OVER_PICK') return err.message;
    if (FRIENDLY[err.code]) return FRIENDLY[err.code];
    if (err.status >= 500) return 'Something went wrong on the server. Try again.';
    return err.message;
  }
  if (err instanceof Error) return err.message;
  return 'Something went wrong.';
}
