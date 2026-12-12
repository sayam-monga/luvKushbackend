import { cookies } from 'next/headers';
import { NextResponse, type NextRequest } from 'next/server';

/**
 * Keeps the refresh token out of reach of page scripts.
 *
 * The browser never sees the refresh token: login and refresh go through these same-origin routes,
 * which call the API server-to-server and keep the token in an httpOnly cookie scoped to /api/session.
 * The short-lived access token is returned to the page and held in memory only.
 *
 *   POST /api/session/login    body = LoginRequest      -> LoginResponse without refreshToken
 *   POST /api/session/refresh  (cookie)                 -> AuthTokens without refreshToken
 *   POST /api/session/logout   (cookie)                 -> 204, cookie cleared
 */

const API_URL = (process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1').replace(/\/$/, '');
const COOKIE = 'wos_rt';
const COOKIE_PATH = '/api/session';
// Matches the API's refresh token lifetime; the API is the real judge of expiry
const MAX_AGE_S = 30 * 24 * 60 * 60;

export const dynamic = 'force-dynamic';

function upstreamHeaders(req: NextRequest) {
  const h: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Client-Platform': 'web' };
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) h['X-Forwarded-For'] = fwd;
  const ua = req.headers.get('user-agent');
  if (ua) h['User-Agent'] = ua;
  return h;
}

async function setRefreshCookie(token: string) {
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: COOKIE_PATH,
    maxAge: MAX_AGE_S,
  });
}

async function clearRefreshCookie() {
  (await cookies()).set(COOKIE, '', { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', path: COOKIE_PATH, maxAge: 0 });
}

/** Passes the API's answer through, moving any refresh token into the cookie. */
async function relay(res: Response) {
  const text = await res.text();
  let body: unknown = undefined;
  try { body = text ? JSON.parse(text) : undefined; } catch { body = { message: text }; }
  if (res.ok && body && typeof body === 'object' && 'refreshToken' in body) {
    const { refreshToken, ...rest } = body as { refreshToken: string } & Record<string, unknown>;
    await setRefreshCookie(refreshToken);
    return NextResponse.json({ ...rest, refreshToken: '' }, { status: res.status, headers: { 'Cache-Control': 'no-store' } });
  }
  if (res.status === 401) await clearRefreshCookie();
  return NextResponse.json(body ?? {}, { status: res.status, headers: { 'Cache-Control': 'no-store' } });
}

const unreachable = () => NextResponse.json({ code: 'NETWORK_ERROR', message: 'Cannot reach the server' }, { status: 502 });

export async function POST(req: NextRequest, { params }: { params: Promise<{ action: string }> }) {
  const { action } = await params;

  // Same-origin only: these routes act on a cookie, so refuse calls started by other sites
  const origin = req.headers.get('origin');
  if (origin && origin !== req.nextUrl.origin) return NextResponse.json({ code: 'FORBIDDEN_ORIGIN', message: 'Cross-site request refused' }, { status: 403 });

  if (action === 'login') {
    const body = await req.text();
    try {
      return await relay(await fetch(`${API_URL}/auth/login`, { method: 'POST', headers: upstreamHeaders(req), body, cache: 'no-store' }));
    } catch { return unreachable(); }
  }

  if (action === 'refresh') {
    const token = (await cookies()).get(COOKIE)?.value;
    if (!token) return NextResponse.json({ code: 'SESSION_EXPIRED', message: 'Session expired' }, { status: 401 });
    try {
      return await relay(await fetch(`${API_URL}/auth/refresh`, { method: 'POST', headers: upstreamHeaders(req), body: JSON.stringify({ refreshToken: token }), cache: 'no-store' }));
    } catch { return unreachable(); }
  }

  if (action === 'logout') {
    await clearRefreshCookie();
    return new NextResponse(null, { status: 204 });
  }

  return NextResponse.json({ code: 'NOT_FOUND', message: 'Unknown session action' }, { status: 404 });
}
