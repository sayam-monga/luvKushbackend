import type { RealtimeOrderEvent } from '@wholesaleos/contracts';
import { alertFromEvent, alertFromPushData, alertReducer, currentAlert, emptyAlertQueue, waitingCount } from '../lib/alert-queue';

const o = (id: string, urgent = false) => ({ orderId: id, number: `ORD-${id}`, customerName: 'C', itemCount: 2, urgent });

describe('alert queue', () => {
  it('queues several orders and shows the count of those waiting', () => {
    let q = alertReducer(emptyAlertQueue, { type: 'enqueue', order: o('1') });
    q = alertReducer(q, { type: 'enqueue', order: o('2') });
    q = alertReducer(q, { type: 'enqueue', order: o('3') });
    expect(currentAlert(q)?.orderId).toBe('1'); expect(waitingCount(q)).toBe(2);
  });
  it('ignores a duplicate (socket + push for the same order)', () => {
    let q = alertReducer(emptyAlertQueue, { type: 'enqueue', order: o('1') });
    q = alertReducer(q, { type: 'enqueue', order: o('1') });
    expect(q.items).toHaveLength(1);
  });
  it('urgent orders ring before normal ones, order of arrival otherwise', () => {
    let q = alertReducer(emptyAlertQueue, { type: 'enqueue', order: o('1') });
    q = alertReducer(q, { type: 'enqueue', order: o('2') });
    q = alertReducer(q, { type: 'enqueue', order: o('3', true) });
    expect(q.items.map((i) => i.orderId)).toEqual(['3', '1', '2']);
  });
  it('dismiss advances to the next and empties the queue', () => {
    let q = alertReducer(emptyAlertQueue, { type: 'enqueue', order: o('1') });
    q = alertReducer(q, { type: 'enqueue', order: o('2') });
    q = alertReducer(q, { type: 'dismiss', orderId: '1' });
    expect(currentAlert(q)?.orderId).toBe('2'); expect(waitingCount(q)).toBe(0);
    q = alertReducer(q, { type: 'dismiss', orderId: '2' });
    expect(currentAlert(q)).toBeNull();
  });
  it('only order.created for a PENDING order rings', () => {
    const e: RealtimeOrderEvent = { event: 'order.created', orderId: 'a', number: 'N', customerName: 'C', status: 'PENDING', isUrgent: true, itemCount: 4 };
    expect(alertFromEvent(e)).toEqual({ orderId: 'a', number: 'N', customerName: 'C', itemCount: 4, urgent: true });
    expect(alertFromEvent({ ...e, event: 'order.ready' })).toBeNull();
    expect(alertFromEvent({ ...e, status: 'PICKING' })).toBeNull();
  });
  it('parses the push data payload', () => {
    expect(alertFromPushData({ type: 'order.created', orderId: 'x', number: 'N1', urgent: true })?.urgent).toBe(true);
    expect(alertFromPushData({ type: 'order.ready', orderId: 'x' })).toBeNull();
    expect(alertFromPushData(undefined)).toBeNull();
  });
});
