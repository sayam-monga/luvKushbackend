'use client';

import { ORDER_EVENTS, type RealtimeOrderEvent } from '@wholesaleos/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import Link from 'next/link';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { API_URL, ensureAccessToken } from './api/client';
import { authApi } from './api/endpoints';
import { sessionStore } from './api/session';
import { useAuth } from './auth';

/** Socket.IO lives on the API server root, not under /api/v1. */
const SOCKET_ORIGIN = API_URL.replace(/\/api\/v\d+$/, '');
const SOUND_KEY = 'wos.alertSound';
// Long enough to read an order number and reach "View"; short enough not to pile up on a busy day
const TOAST_MS = 8_000;
// Most toasts kept on screen at once; older ones drop off first
const MAX_TOASTS = 3;
// Give up re-authenticating the socket after this many rejections in a row (session is probably gone)
const MAX_AUTH_RETRIES = 3;

export interface Toast { id: number; title: string; body?: string; href?: string; actionLabel?: string }

interface RealtimeState {
  connected: boolean;
  soundOn: boolean;
  setSoundOn: (on: boolean) => void;
  toasts: Toast[];
  pushToast: (t: Omit<Toast, 'id'>) => void;
  dismiss: (id: number) => void;
}

const Ctx = createContext<RealtimeState | null>(null);

/** Orders this tab just moved itself (e.g. "Order ready" from the packing panel); no alert for our own action. */
const selfActions = new Set<string>();
export function markSelfAction(orderId: string) {
  selfActions.add(orderId);
  // The socket echo arrives within a second or two; forget it afterwards so later events still alert
  setTimeout(() => selfActions.delete(orderId), 10_000);
}

let audioCtx: AudioContext | null = null;
/** Two soft sine notes. Quiet on purpose: a nudge, not an alarm. */
function chime() {
  try {
    audioCtx ??= new AudioContext();
    const ctx = audioCtx;
    if (ctx.state === 'suspended') void ctx.resume();
    const t0 = ctx.currentTime;
    for (const [freq, at] of [[880, 0], [1318.5, 0.14]] as const) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0, t0 + at);
      gain.gain.linearRampToValueAtTime(0.08, t0 + at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + at + 0.5);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t0 + at);
      osc.stop(t0 + at + 0.55);
    }
  } catch {
    // No audio device or blocked by the browser: the toast still shows
  }
}

export function RealtimeProvider({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, can } = useAuth();
  const qc = useQueryClient();
  const [connected, setConnected] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [soundOn, setSound] = useState(true);
  const soundRef = useRef(true);
  const nextId = useRef(1);
  const canOrders = can('order.read');

  useEffect(() => {
    const on = localStorage.getItem(SOUND_KEY) !== 'off';
    setSound(on);
    soundRef.current = on;
    // Browsers only allow audio after a user gesture; unlock it on the first click
    const unlock = () => { try { audioCtx ??= new AudioContext(); void audioCtx.resume(); } catch { /* no audio */ } };
    window.addEventListener('pointerdown', unlock, { once: true });
    return () => window.removeEventListener('pointerdown', unlock);
  }, []);

  const setSoundOn = useCallback((on: boolean) => {
    setSound(on);
    soundRef.current = on;
    localStorage.setItem(SOUND_KEY, on ? 'on' : 'off');
  }, []);

  const dismiss = useCallback((id: number) => setToasts((ts) => ts.filter((t) => t.id !== id)), []);
  const pushToast = useCallback((t: Omit<Toast, 'id'>) => {
    const id = nextId.current++;
    setToasts((ts) => [...ts, { ...t, id }].slice(-MAX_TOASTS));
    setTimeout(() => dismiss(id), TOAST_MS);
  }, [dismiss]);

  useEffect(() => {
    if (!isAuthenticated || !canOrders) return;
    let token = sessionStore.getAccessToken();
    let authFailures = 0;
    const socket: Socket = io(SOCKET_ORIGIN, {
      // A function, so every reconnect sends the newest access token (fetched via the cookie after a reload)
      auth: (cb) => { void ensureAccessToken().finally(() => cb({ token: sessionStore.getAccessToken() })); },
      transports: ['websocket'],
    });

    socket.on('connect', () => { setConnected(true); authFailures = 0; });
    socket.on('disconnect', async (reason) => {
      setConnected(false);
      // The server drops sockets whose token is expired or revoked. Any REST call refreshes the
      // token (or signs the user out), then we reconnect with the new one.
      if (reason === 'io server disconnect' && authFailures < MAX_AUTH_RETRIES) {
        authFailures++;
        try { await authApi.me(); socket.connect(); } catch { /* signed out; the app redirects to login */ }
      }
    });

    const onOrder = (p: RealtimeOrderEvent) => {
      qc.invalidateQueries({ queryKey: ['orders'] });
      qc.invalidateQueries({ queryKey: ['order', p.orderId] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      if (p.event === 'order.created' || p.event === 'order.cancelled' || p.event === 'order.invoiced') qc.invalidateQueries({ queryKey: ['stock'] });
      if (p.event === 'order.ready' && !selfActions.has(p.orderId)) {
        pushToast({ title: `Order ${p.number} is ready`, body: p.customerName, href: `/orders/${p.orderId}`, actionLabel: 'View' });
        if (soundRef.current) chime();
      }
    };
    for (const e of ORDER_EVENTS) socket.on(e, onOrder);
    socket.on('notification.created', () => qc.invalidateQueries({ queryKey: ['notifications'] }));

    // Log-in as someone else or a token refresh in another tab: reconnect with the new identity
    const onSession = () => {
      const t = sessionStore.getAccessToken();
      if (t && t !== token) { token = t; authFailures = 0; socket.disconnect().connect(); }
    };
    window.addEventListener('wos:session', onSession);
    window.addEventListener('storage', onSession);
    return () => {
      window.removeEventListener('wos:session', onSession);
      window.removeEventListener('storage', onSession);
      socket.removeAllListeners();
      socket.disconnect();
      setConnected(false);
    };
  }, [isAuthenticated, canOrders, qc, pushToast]);

  const value = useMemo(() => ({ connected, soundOn, setSoundOn, toasts, pushToast, dismiss }), [connected, soundOn, setSoundOn, toasts, pushToast, dismiss]);
  return (
    <Ctx.Provider value={value}>
      {children}
      <Toaster toasts={toasts} dismiss={dismiss} />
    </Ctx.Provider>
  );
}

export function useRealtime() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useRealtime must be used inside RealtimeProvider');
  return c;
}

function Toaster({ toasts, dismiss }: { toasts: Toast[]; dismiss: (id: number) => void }) {
  if (!toasts.length) return null;
  return (
    <div className="no-print pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[340px] flex-col gap-2" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} role="status" className="pointer-events-auto flex items-start gap-3 rounded-lg border border-zinc-200 bg-white px-4 py-3 shadow-pop">
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-medium text-zinc-900">{t.title}</div>
            {t.body && <div className="truncate text-[12px] text-zinc-500">{t.body}</div>}
          </div>
          {t.href && (
            <Link href={t.href} onClick={() => dismiss(t.id)} className="shrink-0 text-[13px] font-medium text-brand-600 hover:text-brand-700">
              {t.actionLabel ?? 'View'}
            </Link>
          )}
          <button type="button" onClick={() => dismiss(t.id)} className="-mr-1 shrink-0 rounded p-0.5 text-zinc-400 hover:text-zinc-700" aria-label="Dismiss">
            <X className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>
      ))}
    </div>
  );
}
