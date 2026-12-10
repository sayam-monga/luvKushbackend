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
  IDEMPOTENCY_KEY_REUSED: 'This was already submitted with different details. Go back and try again.',
};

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
    if (err.code === 'WRONG_ITEM' || err.code === 'OVER_PICK') return err.message;
    if (FRIENDLY[err.code]) return FRIENDLY[err.code];
    if (err.status >= 500) return 'Something went wrong on the server. Try again.';
    return err.message;
  }
  if (err instanceof Error) return err.message;
  return 'Something went wrong.';
}
