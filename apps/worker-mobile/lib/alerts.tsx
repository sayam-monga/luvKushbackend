import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, type ReactNode } from 'react';
import { Platform } from 'react-native';
import { alertFromEvent, alertFromPushData, alertReducer, currentAlert, emptyAlertQueue, waitingCount, type AlertOrder } from './alert-queue';
import { ordersApi } from './api/endpoints';
import { useAuth } from './auth';
import { onOrderEvent } from './realtime';
import { configureForegroundHandler } from './push';
import { feedback } from './sound';

interface AlertsState {
  current: AlertOrder | null;
  waiting: number;
  dismiss: (orderId: string) => void;
  /** Dev/Settings: ring a fake order to check volume and layout */
  testAlert: () => void;
}
const AlertsContext = createContext<AlertsState | null>(null);
export const useAlerts = () => {
  const c = useContext(AlertsContext);
  if (!c) throw new Error('useAlerts must be used inside AlertsProvider');
  return c;
};

/**
 * Owns the new-order alert queue. Sources: socket `order.created` (app open) and a foreground push
 * (same order arrives twice; the queue de-duplicates by orderId). Tapping a system notification
 * deep-links to the order. The alarm plays while the queue is not empty.
 */
export function AlertsProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useAuth();
  const router = useRouter();
  const qc = useQueryClient();
  const [queue, dispatch] = useReducer(alertReducer, emptyAlertQueue);
  const current = currentAlert(queue);

  useEffect(() => { configureForegroundHandler(); }, []);

  // Live socket events
  useEffect(() => {
    if (!isAuthenticated) { dispatch({ type: 'clear' }); return; }
    const off = onOrderEvent((e) => {
      const a = alertFromEvent(e);
      if (a) dispatch({ type: 'enqueue', order: a });
      // Order gone (cancelled, or taken by someone) while its alert is waiting: drop it
      if (e.event === 'order.cancelled') dispatch({ type: 'dismiss', orderId: e.orderId });
    });
    return off;
  }, [isAuthenticated]);

  // Push received while the app is open (socket may have missed it), and taps on a notification
  useEffect(() => {
    if (Platform.OS === 'web' || !isAuthenticated) return;
    const recv = Notifications.addNotificationReceivedListener((n) => {
      const a = alertFromPushData(n.request.content.data as Record<string, unknown>);
      if (!a) return;
      void ordersApi.get(a.orderId).then((o) => {
        if (o.status === 'PENDING') dispatch({ type: 'enqueue', order: { ...a, customerName: o.customerName, itemCount: o.items.length, number: o.number } });
      }).catch(() => undefined);
    });
    const tap = Notifications.addNotificationResponseReceivedListener((r) => {
      const d = r.notification.request.content.data as { orderId?: string } | undefined;
      if (d?.orderId) { void qc.invalidateQueries({ queryKey: ['orders'] }); router.push(`/order/${d.orderId}`); }
    });
    return () => { recv.remove(); tap.remove(); };
  }, [isAuthenticated, router, qc]);

  // Cold start from a tapped notification
  const last = Platform.OS === 'web' ? null : Notifications.useLastNotificationResponse();
  useEffect(() => {
    const d = last?.notification.request.content.data as { orderId?: string } | undefined;
    if (isAuthenticated && d?.orderId) router.push(`/order/${d.orderId}`);
  }, [last, isAuthenticated, router]);

  // Alarm runs while anything is waiting
  const ringing = !!current;
  useEffect(() => {
    if (ringing) feedback.startAlarm(); else feedback.stopAll();
    return () => feedback.stopAll();
  }, [ringing]);

  const dismiss = useCallback((orderId: string) => dispatch({ type: 'dismiss', orderId }), []);
  const testAlert = useCallback(() => dispatch({ type: 'enqueue', order: { orderId: `test-${Date.now()}`, number: 'ORD-TEST', customerName: 'Test customer', itemCount: 3, urgent: false } }), []);

  const value = useMemo(() => ({ current, waiting: waitingCount(queue), dismiss, testAlert }), [current, queue, dismiss, testAlert]);
  return <AlertsContext.Provider value={value}>{children}</AlertsContext.Provider>;
}
