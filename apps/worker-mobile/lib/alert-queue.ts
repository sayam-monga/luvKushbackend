import type { RealtimeOrderEvent } from '@wholesaleos/contracts';

/** Pure queue behind the full-screen new-order alert. Several orders can arrive while one alarm rings. */

export interface AlertOrder { orderId: string; number: string; customerName: string; itemCount: number; urgent: boolean }
export interface AlertQueue { items: AlertOrder[] }
export const emptyAlertQueue: AlertQueue = { items: [] };

export type AlertAction =
  | { type: 'enqueue'; order: AlertOrder }
  | { type: 'dismiss'; orderId: string }
  | { type: 'clear' };

export function alertReducer(s: AlertQueue, a: AlertAction): AlertQueue {
  switch (a.type) {
    case 'enqueue': {
      // Socket reconnects and push+socket duplicates must not ring twice for the same order
      if (s.items.some((i) => i.orderId === a.order.orderId)) return s;
      const items = [...s.items, a.order];
      // Urgent orders ring first; otherwise arrival order
      items.sort((x, y) => Number(y.urgent) - Number(x.urgent));
      return { items };
    }
    case 'dismiss': return { items: s.items.filter((i) => i.orderId !== a.orderId) };
    case 'clear': return emptyAlertQueue;
  }
}

export const currentAlert = (s: AlertQueue): AlertOrder | null => s.items[0] ?? null;
export const waitingCount = (s: AlertQueue) => Math.max(0, s.items.length - 1);

/** Only brand new, still pending orders ring. */
export function alertFromEvent(e: RealtimeOrderEvent): AlertOrder | null {
  if (e.event !== 'order.created' || e.status !== 'PENDING') return null;
  return { orderId: e.orderId, number: e.number, customerName: e.customerName, itemCount: e.itemCount, urgent: e.isUrgent };
}

/** Pushed data payload: {type:'order.created', orderId, number, urgent}. Customer and count are not in it. */
export function alertFromPushData(d: Record<string, unknown> | undefined): AlertOrder | null {
  if (!d || d.type !== 'order.created' || typeof d.orderId !== 'string') return null;
  return { orderId: d.orderId, number: String(d.number ?? ''), customerName: '', itemCount: 0, urgent: d.urgent === true };
}
