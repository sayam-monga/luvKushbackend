import type { OrderItemView } from '@wholesaleos/contracts';
import { canMarkReady, initialPackState, lineProgress, lineState, orderProgress, packReducer, qty, readySummary, scanErrorBanner } from '../lib/packing';

const item = (over: Partial<OrderItemView> = {}): OrderItemView => ({
  id: 'i1', lineNo: 1, productId: 'p', sku: 'SKU', description: 'Thing', unitId: 'u', unitCode: 'BOX',
  quantity: '2.0000', pickedQuantity: '0.0000', isShort: false, shortReason: null, unitPrice: null, discountPercent: null, lineTotal: null, ...over,
});

describe('line completeness', () => {
  it('open, done, short', () => {
    expect(lineState(item())).toBe('open');
    expect(lineState(item({ pickedQuantity: '1.0000' }))).toBe('open');
    expect(lineState(item({ pickedQuantity: '2.0000' }))).toBe('done');
    expect(lineState(item({ isShort: true, pickedQuantity: '1.0000', shortReason: 'Damaged' }))).toBe('short');
    // fully packed wins over a stale short flag, same as the server
    expect(lineState(item({ isShort: true, pickedQuantity: '2.0000' }))).toBe('done');
  });
  it('progress is clamped', () => {
    expect(lineProgress(item({ pickedQuantity: '1' }))).toBe(0.5);
    expect(lineProgress(item({ pickedQuantity: '9' }))).toBe(1);
  });
  it('counts finished lines', () => {
    expect(orderProgress([item(), item({ id: 'b', pickedQuantity: '2' }), item({ id: 'c', isShort: true })])).toEqual({ finished: 2, total: 3 });
  });
  it('formats quantities', () => { expect(qty('3.0000')).toBe('3'); expect(qty('2.5000')).toBe('2.5'); });
});

describe('ORDER READY enabled logic', () => {
  it('disabled while any line is open', () => {
    expect(canMarkReady([item({ pickedQuantity: '2' }), item({ id: 'b' })])).toBe(false);
  });
  it('enabled when all lines are packed or short and something was packed', () => {
    expect(canMarkReady([item({ pickedQuantity: '2' }), item({ id: 'b', isShort: true, shortReason: 'x' })])).toBe(true);
  });
  it('disabled when everything is short and nothing packed (server: NOTHING_PACKED)', () => {
    expect(canMarkReady([item({ isShort: true })])).toBe(false);
    expect(canMarkReady([])).toBe(false);
  });
  it('summary splits packed / short / open', () => {
    const s = readySummary([item({ pickedQuantity: '2' }), item({ id: 'b', isShort: true }), item({ id: 'c' })]);
    expect([s.packed.length, s.short.length, s.open.length]).toEqual([1, 1, 1]);
  });
});

describe('packing screen reducer', () => {
  const matched = { itemId: 'i1', sku: 'S', description: 'Thing' };
  it('scan_ok flashes the line and re-triggers on repeat', () => {
    const a = packReducer(initialPackState, { type: 'scan_ok', matched });
    const b = packReducer(a, { type: 'scan_ok', matched });
    expect(a.flash).toEqual({ itemId: 'i1', nonce: 1 });
    expect(b.flash?.nonce).toBe(2);
    expect(b.scanCount).toBe(2);
  });
  it('scan_ok clears an earlier error banner', () => {
    const e = packReducer(initialPackState, { type: 'scan_error', code: 'OVER_PICK', message: 'Only 1 more' });
    expect(e.banner?.code).toBe('OVER_PICK');
    expect(packReducer(e, { type: 'scan_ok', matched }).banner).toBeNull();
  });
  it('WRONG_ITEM banner reads "Not on this order: <message>"', () => {
    const b = scanErrorBanner('WRONG_ITEM', 'Hinge (HNG) is not on this order');
    expect(b.message).toBe('Not on this order: Hinge (HNG) is not on this order');
  });
  it('handles ALREADY_COMPLETE, UNKNOWN_CODE and OVER_PICK', () => {
    for (const code of ['ALREADY_COMPLETE', 'UNKNOWN_CODE', 'OVER_PICK']) {
      const s = packReducer(initialPackState, { type: 'scan_error', code, message: 'm' });
      expect(s.banner?.code).toBe(code); expect(s.cancelled).toBe(false);
    }
  });
  it('a 422 on a cancelled order flips to the cancelled state', () => {
    const s = packReducer(initialPackState, { type: 'scan_error', code: 'ORDER_NOT_BEING_PACKED', message: 'This order is cancelled' });
    expect(s.cancelled).toBe(true); expect(s.banner).toBeNull();
    expect(packReducer(initialPackState, { type: 'cancelled' }).cancelled).toBe(true);
  });
  it('dismiss clears the banner', () => {
    const e = packReducer(initialPackState, { type: 'scan_error', code: 'UNKNOWN_CODE', message: 'x' });
    expect(packReducer(e, { type: 'dismiss_banner' }).banner).toBeNull();
  });
});
