/** Pure error types and message mapping. No React Native imports so it can be unit tested anywhere. */

export interface ApiErrorBody {
  statusCode?: number;
  code?: string;
  message?: string | string[];
  issues?: { path: string | (string | number)[]; message: string }[];
  requestId?: string;
  missing?: string[];
  [k: string]: unknown;
}

/** Every non-2xx response and network failure surfaces as an ApiError. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly issues: { path: string; message: string }[];
  readonly requestId?: string;
  readonly body: ApiErrorBody;

  constructor(status: number, body: ApiErrorBody) {
    const msg = Array.isArray(body.message) ? body.message.join('; ') : body.message;
    super(msg || `Request failed (${status})`);
    this.name = 'ApiError';
    this.status = status;
    this.code = body.code ?? (status === 400 && body.issues ? 'VALIDATION_FAILED' : `HTTP_${status}`);
    this.issues = (body.issues ?? []).map((i) => ({
      path: Array.isArray(i.path) ? i.path.join('.') : String(i.path ?? ''),
      message: i.message,
    }));
    this.requestId = body.requestId;
    this.body = body;
  }

  /** True when the server processed and rejected the request (safe to change the payload and resend). */
  get isClientError() {
    return this.status >= 400 && this.status < 500;
  }
}

const FRIENDLY: Record<string, string> = {
  NETWORK_ERROR: 'Cannot reach the server. Check your connection and try again.',
  STALE_VERSION: 'This record was changed by someone else. Reload to see the latest version, then try again.',
  SESSION_EXPIRED: 'Your session has expired. Please sign in again.',
  REFRESH_TOKEN_REUSED: 'Your session was signed out for security. Please sign in again.',
  IDEMPOTENCY_KEY_REUSED: 'This form was already submitted with different details. Go back and try again.',
};

function humanize(path: string) {
  const last = path.split('.').filter((p) => !/^\d+$/.test(p)).pop() ?? path;
  return last.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
}

/** Turns any thrown value into a sentence suitable for an error banner. */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === 'PERMISSION_DENIED') {
      const missing = Array.isArray(err.body.missing) ? ` (needs ${err.body.missing.join(', ')})` : '';
      return `You do not have permission to do this${missing}.`;
    }
    if (FRIENDLY[err.code]) return FRIENDLY[err.code];
    if (err.status === 404 && /^Cannot (GET|POST|PUT|PATCH|DELETE)/.test(err.message)) {
      return 'This feature is not available on the server yet.';
    }
    if (err.issues.length) {
      return err.issues.map((i) => (i.path ? `${humanize(i.path)}: ${i.message}` : i.message)).join('. ');
    }
    if (err.status >= 500) {
      return `Something went wrong on the server. Please try again.${err.requestId ? ` (ref ${err.requestId.slice(0, 8)})` : ''}`;
    }
    return err.message;
  }
  if (err instanceof Error) return err.message;
  return 'Something went wrong.';
}

const CHEQUE_ERRORS: Record<string, string> = {
  CHEQUE_ALREADY_CLEARED: 'This cheque has already cleared, so it cannot bounce. Use "Reverse payment" instead.',
  CHEQUE_NOT_IN_HAND: 'This cheque is no longer in hand. Pull down to refresh and see its latest status.',
  CHEQUE_NOT_PENDING: 'This cheque is not pending any more. Pull down to refresh and see its latest status.',
  NOT_A_CHEQUE: 'This payment was not made by cheque.',
};

/** Cheque lifecycle errors have friendlier wording than the generic mapping. */
export function chequeActionError(e: unknown): string {
  if (e instanceof ApiError && CHEQUE_ERRORS[e.code]) return CHEQUE_ERRORS[e.code];
  return errorMessage(e);
}
