import type { AuthTokens } from '@wholesaleos/contracts';
import { sessionStore } from './session';

export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1').replace(/\/$/, '');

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
  IDEMPOTENCY_KEY_REUSED: 'This form was already submitted with different details. Refresh the page and try again.',
};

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
    if (err.status >= 500) return `Something went wrong on the server. Please try again.${err.requestId ? ` (ref ${err.requestId.slice(0, 8)})` : ''}`;
    return err.message;
  }
  if (err instanceof Error) return err.message;
  return 'Something went wrong.';
}

function humanize(path: string) {
  const last = path.split('.').filter((p) => !/^\d+$/.test(p)).pop() ?? path;
  return last.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
}

// ───────────── Refresh handling ─────────────

let refreshInFlight: Promise<boolean> | null = null;

async function doRefresh(): Promise<boolean> {
  try {
    // Same-origin route: the refresh token travels only as an httpOnly cookie
    const res = await fetch('/api/session/refresh', { method: 'POST', credentials: 'same-origin', headers: { Accept: 'application/json' } });
    if (!res.ok) return false;
    const tokens = (await res.json()) as AuthTokens;
    sessionStore.saveTokens(tokens);
    return true;
  } catch {
    return false;
  }
}

/** Gets an access token after a page load, when only the cookie is left. */
export function ensureAccessToken(): Promise<boolean> {
  return sessionStore.getAccessToken() ? Promise.resolve(true) : refreshTokens(null);
}

/**
 * Refresh tokens rotate and a replayed token revokes the session, so two tabs must
 * never refresh with the same token. A cross-tab Web Lock serialises refreshes; each
 * refresh reads the cookie when it runs, so it always carries the newest token.
 */
function refreshTokens(staleAccessToken: string | null): Promise<boolean> {
  if (!refreshInFlight) {
    const run = async () => {
      if (sessionStore.getAccessToken() !== staleAccessToken && sessionStore.getAccessToken()) return true;
      return doRefresh();
    };
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
    const p: Promise<boolean> = locks ? (locks.request('wos-token-refresh', run) as unknown as Promise<boolean>) : run();
    refreshInFlight = p.finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight!;
}

let onAuthFailure: () => void = () => {
  if (typeof window === 'undefined') return;
  sessionStore.clear();
  void fetch('/api/session/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => undefined);
  if (!window.location.pathname.startsWith('/login')) {
    const next = encodeURIComponent(window.location.pathname + window.location.search);
    window.location.href = `/login?next=${next}`;
  }
};
export function setAuthFailureHandler(fn: () => void) {
  onAuthFailure = fn;
}

// ───────────── Core request ─────────────

export type Query = Record<string, string | number | boolean | null | undefined>;

export interface RequestOptions {
  query?: Query;
  body?: unknown;
  /** Send an Idempotency-Key so a retried write is applied once. */
  idempotencyKey?: string;
  /** false for login/register: no bearer token and no refresh-on-401. */
  auth?: boolean;
  signal?: AbortSignal;
}

function buildUrl(path: string, query?: Query) {
  const url = new URL(`${API_URL}${path.startsWith('/') ? path : `/${path}`}`);
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v === undefined || v === null || v === '' || v === false) continue;
      url.searchParams.set(k, String(v));
    }
  }
  return url.toString();
}

export async function request<T>(method: string, path: string, opts: RequestOptions = {}): Promise<T> {
  const useAuth = opts.auth !== false;
  const send = async () => {
    if (useAuth && !sessionStore.getAccessToken()) await ensureAccessToken();
    const token = useAuth ? sessionStore.getAccessToken() : null;
    const headers: Record<string, string> = { 'X-Client-Platform': 'web', Accept: 'application/json' };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;
    if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;
    try {
      const res = await fetch(buildUrl(path, opts.query), {
        method,
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: opts.signal,
      });
      return { res, token };
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') throw e;
      throw new ApiError(0, { code: 'NETWORK_ERROR', message: 'Cannot reach the server' });
    }
  };

  let { res, token } = await send();
  if (res.status === 401 && useAuth) {
    const ok = await refreshTokens(token);
    if (!ok) {
      onAuthFailure();
      throw new ApiError(401, { code: 'SESSION_EXPIRED', message: 'Session expired' });
    }
    ({ res } = await send());
    if (res.status === 401) {
      onAuthFailure();
      throw new ApiError(401, { code: 'SESSION_EXPIRED', message: 'Session expired' });
    }
  }

  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let data: unknown = undefined;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { message: text };
    }
  }
  if (!res.ok) throw new ApiError(res.status, (data as ApiErrorBody) ?? {});
  return data as T;
}

export const api = {
  get: <T>(path: string, query?: Query, signal?: AbortSignal) => request<T>('GET', path, { query, signal }),
  post: <T>(path: string, body?: unknown, opts: Omit<RequestOptions, 'body'> = {}) => request<T>('POST', path, { ...opts, body: body ?? {} }),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, { body: body ?? {} }),
  patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, { body: body ?? {} }),
  del: <T>(path: string) => request<T>('DELETE', path),
};
