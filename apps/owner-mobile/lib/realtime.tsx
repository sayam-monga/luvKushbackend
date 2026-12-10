import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { io, type Socket } from 'socket.io-client';
import { T } from '../components/ui';
import { API_URL } from './api/client';
import { sessionStore } from './api/session';
import { useAuth } from './auth';
import { colors } from './theme';

/** Socket.IO lives at the server root, not under /api/v1. */
export const SOCKET_URL = API_URL.replace(/\/api\/v\d+$/, '');
const ORDER_EVENTS = ['order.created', 'order.picking_started', 'order.ready', 'order.cancelled', 'order.invoiced', 'order.updated'];
// A toast stays long enough to read a customer name and an item count, short enough not to pile up
const TOAST_MS = 5000;

interface Toast { title: string; body: string; orderId?: string }
const RealtimeContext = createContext<{ connected: boolean }>({ connected: false });
export const useRealtime = () => useContext(RealtimeContext);

/**
 * Live updates. Events are hints: they only invalidate cached queries, the REST API stays the
 * source of truth. The socket authenticates with the current access token; on reconnect the
 * token is re-read so a refreshed token is used.
 */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated, locked } = useAuth();
  const qc = useQueryClient();
  const router = useRouter();
  const [connected, setConnected] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!isAuthenticated || locked) return;
    const socket: Socket = io(SOCKET_URL, {
      transports: ['websocket'],
      auth: (cb) => cb({ token: sessionStore.getAccessToken() }),
      reconnectionDelayMax: 15_000, // back off to 15s so a dead server is not hammered
    });
    socket.on('connect', () => setConnected(true));
    socket.on('disconnect', () => setConnected(false));
    // Auth failure (expired access token): the next REST call refreshes it, then we reconnect
    socket.on('error', () => { setTimeout(() => socket.connect(), 5000); });
    const refresh = () => { for (const k of ['orders', 'dashboard']) void qc.invalidateQueries({ queryKey: [k] }); };
    ORDER_EVENTS.forEach((e) => socket.on(e, refresh));
    socket.on('notification.created', (p: Toast) => {
      void qc.invalidateQueries({ queryKey: ['notifications'] });
      setToast(p);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setToast(null), TOAST_MS);
    });
    return () => { socket.removeAllListeners(); socket.disconnect(); setConnected(false); if (timer.current) clearTimeout(timer.current); };
  }, [isAuthenticated, locked, qc]);

  const value = useMemo(() => ({ connected }), [connected]);
  return (
    <RealtimeContext.Provider value={value}>
      {children}
      {toast ? (
        <Pressable
          accessibilityRole="alert"
          style={st.toast}
          onPress={() => { setToast(null); if (toast.orderId) router.push(`/orders/${toast.orderId}`); }}
        >
          <T v="small" weight="semibold" color={colors.white}>{toast.title}</T>
          <T v="small" color="#E4E4E7">{toast.body}</T>
        </Pressable>
      ) : null}
    </RealtimeContext.Provider>
  );
}

const st = StyleSheet.create({
  toast: { position: 'absolute', top: 54, left: 16, right: 16, backgroundColor: '#18181B', borderRadius: 8, padding: 12, gap: 2 },
});
