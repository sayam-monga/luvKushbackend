import { ORDER_EVENTS, type RealtimeOrderEvent } from '@wholesaleos/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { io, type Socket } from 'socket.io-client';
import { API_ORIGIN, refreshTokens } from './api/client';
import { sessionStore } from './api/session';
import { useAuth } from './auth';

type Listener = (e: RealtimeOrderEvent) => void;
const listeners = new Set<Listener>();
/** Subscribe to every order.* socket event (alert queue, packing screen cancel detection). */
export function onOrderEvent(fn: Listener) { listeners.add(fn); return () => { listeners.delete(fn); }; }

const RealtimeContext = createContext<{ connected: boolean }>({ connected: false });
export const useRealtime = () => useContext(RealtimeContext);

/**
 * Socket.IO at the API origin. `auth` is a function so every (re)connect attempt sends the CURRENT access token,
 * which is how a reconnect after a token refresh picks up the fresh one. The server validates the token only
 * at connect time and answers a bad one with an `error` event + disconnect; we then refresh and retry.
 */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useAuth();
  const qc = useQueryClient();
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!isAuthenticated) { setConnected(false); return; }
    const socket: Socket = io(API_ORIGIN, {
      transports: ['websocket'],
      auth: (cb) => cb({ token: sessionStore.getAccessToken() }),
      reconnection: true, reconnectionDelay: 1000, reconnectionDelayMax: 10_000,
    });
    socket.on('connect', () => { setConnected(true); void qc.invalidateQueries({ queryKey: ['orders'] }); });
    socket.on('disconnect', () => setConnected(false));
    socket.on('error', async (e: { code?: string }) => {
      if (e?.code === 'UNAUTHENTICATED' && (await refreshTokens())) socket.connect();
    });
    for (const name of ORDER_EVENTS) {
      socket.on(name, (payload: RealtimeOrderEvent) => {
        void qc.invalidateQueries({ queryKey: ['orders'] });
        listeners.forEach((l) => l({ ...payload, event: name }));
      });
    }
    // Fresh token after a refresh: reconnect now if we are not connected (a connected socket stays valid)
    const off = sessionStore.onAccessToken(() => { if (!socket.connected) socket.connect(); });
    // Back to the foreground: reconnect if the OS dropped the socket, and refetch what we missed
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') { if (!socket.connected) socket.connect(); void qc.invalidateQueries({ queryKey: ['orders'] }); }
    });
    return () => { off(); sub.remove(); socket.removeAllListeners(); socket.disconnect(); setConnected(false); };
  }, [isAuthenticated, qc]);

  return <RealtimeContext.Provider value={{ connected }}>{children}</RealtimeContext.Provider>;
}
