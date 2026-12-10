import type { AuthTokens } from '@wholesaleos/contracts';
import { clientPlatform } from '../platform';
import { ApiError, type ApiErrorBody } from './errors';
import { sessionStore } from './session';

export { ApiError, errorMessage } from './errors';

/**
 * EXPO_PUBLIC_API_URL is inlined at bundle time. On a real phone "localhost" is the phone itself:
 * set it to the Mac's LAN IP, e.g. http://192.168.1.20:4000/api/v1.
 */
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1').replace(/\/$/, '');
/** Socket.IO lives at the API origin (no /api/v1 path). */
export const API_ORIGIN = API_URL.replace(/\/api\/v1$/, '');

let refreshInFlight: Promise<boolean> | null = null;
let lastRefreshWasNetworkError = false;
export const refreshFailedOffline = () => lastRefreshWasNetworkError;

async function doRefresh(): Promise<boolean> {
  const token = sessionStore.getRefreshToken();
  lastRefreshWasNetworkError = false;
  if (!token) return false;
  try {
    const res = await fetch(`${API_URL}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Client-Platform': clientPlatform() },
      body: JSON.stringify({ refreshToken: token }),
    });
    if (!res.ok) return false;
    await sessionStore.saveTokens((await res.json()) as AuthTokens);
    return true;
  } catch {
    lastRefreshWasNetworkError = true;
    return false;
  }
}

/** Refresh tokens rotate and a replay revokes the session: all concurrent 401s share ONE refresh call. */
export function refreshTokens(): Promise<boolean> {
  if (!refreshInFlight) refreshInFlight = doRefresh().finally(() => { refreshInFlight = null; });
  return refreshInFlight;
}

let onAuthFailure: () => void = () => { void sessionStore.clear(); };
export function setAuthFailureHandler(fn: () => void) { onAuthFailure = fn; }

export type Query = Record<string, string | number | boolean | null | undefined>;
export interface RequestOptions { query?: Query; body?: unknown; idempotencyKey?: string; auth?: boolean; signal?: AbortSignal }

export function buildUrl(path: string, query?: Query): string {
  const qs: string[] = [];
  for (const [k, v] of Object.entries(query ?? {})) {
    if (v === undefined || v === null || v === '' || v === false) continue;
    qs.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  }
  return `${API_URL}${path.startsWith('/') ? path : `/${path}`}${qs.length ? `?${qs.join('&')}` : ''}`;
}

export async function request<T>(method: string, path: string, opts: RequestOptions = {}): Promise<T> {
  const useAuth = opts.auth !== false;
  const send = async () => {
    const headers: Record<string, string> = { 'X-Client-Platform': clientPlatform(), Accept: 'application/json' };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    const token = useAuth ? sessionStore.getAccessToken() : null;
    if (token) headers.Authorization = `Bearer ${token}`;
    if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;
    try {
      return await fetch(buildUrl(path, opts.query), { method, headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined, signal: opts.signal });
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') throw e;
      throw new ApiError(0, { code: 'NETWORK_ERROR', message: 'Cannot reach the server' });
    }
  };

  let res = await send();
  if (res.status === 401 && useAuth) {
    // Logout on refresh failure; a network failure during refresh is not a logout
    const ok = await refreshTokens();
    if (!ok) {
      if (lastRefreshWasNetworkError) throw new ApiError(0, { code: 'NETWORK_ERROR', message: 'Cannot reach the server' });
      onAuthFailure();
      throw new ApiError(401, { code: 'SESSION_EXPIRED', message: 'Session expired' });
    }
    res = await send();
    if (res.status === 401) { onAuthFailure(); throw new ApiError(401, { code: 'SESSION_EXPIRED', message: 'Session expired' }); }
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let data: unknown;
  if (text) { try { data = JSON.parse(text); } catch { data = { message: text }; } }
  if (!res.ok) throw new ApiError(res.status, (data as ApiErrorBody) ?? {});
  return data as T;
}

export const api = {
  get: <T>(path: string, query?: Query, signal?: AbortSignal) => request<T>('GET', path, { query, signal }),
  post: <T>(path: string, body?: unknown, opts: Omit<RequestOptions, 'body'> = {}) => request<T>('POST', path, { ...opts, body: body ?? {} }),
  del: <T>(path: string, body?: unknown) => request<T>('DELETE', path, { body }),
};
