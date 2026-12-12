import type { OrderItemView } from '@wholesaleos/contracts';
import { canMarkReady, initialPackState, lineProgress, lineState, looseLines, needText, orderProgress, packedText, packReducer, pickLabel, qrMatchesItem, qty, readySummary, scanErrorBanner } from '../lib/packing';

/** Base-unit figures are what packing is judged on: `picked`/`need` here are pieces, the line unit is a box of 10. */
const item = (over: Partial<OrderItemView> & { picked?: string; need?: string } = {}): OrderItemView => {
  const { picked = '0', need = '20', ...rest } = over;
  return {
    id: 'i1', lineNo: 1, productId: 'p', sku: 'SKU', description: 'Thing', unitId: 'u', unitCode: 'BOX',
    quantity: String(Number(need) / 10), pickedQuantity: String(Number(picked) / 10), isShort: false, shortReason: null,
    baseQuantity: need, pickedBase: picked, baseUnit: 'PCS', picks: [], unitPrice: null, discountPercent: null, lineTotal: null, ...rest,
  };
};

describe('line completeness', () => {
  it('open, done, short', () => {
    expect(lineState(item())).toBe('open');
    expect(lineState(item({ picked: '10' }))).toBe('open');
    expect(lineState(item({ picked: '20' }))).toBe('done');
    expect(lineState(item({ isShort: true, picked: '10', shortReason: 'Damaged' }))).toBe('short');
    // fully packed wins over a stale short flag, same as the server
    expect(lineState(item({ isShort: true, picked: '20' }))).toBe('done');
    // judged on BASE units: a stale line-unit figure must not matter
    expect(lineState(item({ picked: '15', pickedQuantity: '99' }))).toBe('open');
  });
  it('progress is clamped', () => {
    expect(lineProgress(item({ picked: '10' }))).toBe(0.5);
    expect(lineProgress(item({ picked: '90' }))).toBe(1);
  });
  it('keeps a scanned sticker scoped to the selected item and product', () => {
    expect(qrMatchesItem({ productId: 'p', forOrder: { itemId: 'i1', needed: '5', suggested: '5' } }, 'i1', 'p')).toBe(true);
    expect(qrMatchesItem({ productId: 'other', forOrder: { itemId: 'i1', needed: '5', suggested: '5' } }, 'i1', 'p')).toBe(false);
    expect(qrMatchesItem({ productId: 'p', forOrder: { itemId: 'i2', needed: '5', suggested: '5' } }, 'i1', 'p')).toBe(false);
  });
  it('counts finished lines', () => {
    expect(orderProgress([item(), item({ id: 'b', picked: '20' }), item({ id: 'c', isShort: true })])).toEqual({ finished: 2, total: 3 });
  });
  it('formats quantities', () => { expect(qty('3.0000')).toBe('3'); expect(qty('2.5000')).toBe('2.5'); });
  it('shows need and packed in base units', () => {
    expect(needText(item({ need: '15', unitCode: 'PCS' }))).toBe('Need 15 PCS');
    expect(needText(item({ need: '20' }))).toBe('Need 20 PCS (ordered 2 BOX)');
    expect(packedText(item({ picked: '5', need: '15' }))).toBe('5 / 15 PCS');
    expect(pickLabel({ code: 'WQ-000123' })).toBe('WQ-000123');
    expect(pickLabel({ code: null })).toBe('Loose stock');
  });
});

describe('ORDER READY enabled logic', () => {
  it('disabled while any line is open', () => {
    expect(canMarkReady([item({ picked: '20' }), item({ id: 'b' })])).toBe(false);
  });
  it('enabled when all lines are packed or short and something was packed', () => {
    expect(canMarkReady([item({ picked: '20' }), item({ id: 'b', isShort: true, shortReason: 'x' })])).toBe(true);
  });
  it('disabled when everything is short and nothing packed (server: NOTHING_PACKED)', () => {
    expect(canMarkReady([item({ isShort: true })])).toBe(false);
    expect(canMarkReady([])).toBe(false);
  });
  it('never ready while stock was packed without a sticker (every box must be scanned)', () => {
    const loose = item({ picked: '20', picks: [{ id: 'k', code: null, quantity: '20' }] });
    const boxed = item({ id: 'b', picked: '20', picks: [{ id: 'k2', code: 'WQ-000001', quantity: '20' }] });
    expect(looseLines([loose, boxed])).toEqual([loose]);
    expect(canMarkReady([loose])).toBe(false);
    expect(canMarkReady([boxed])).toBe(true);
  });
  it('summary splits packed / short / open', () => {
    const s = readySummary([item({ picked: '20' }), item({ id: 'b', isShort: true }), item({ id: 'c' })]);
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
  it('sticker errors get their own titles and plain wording', () => {
    expect(scanErrorBanner('QR_NOT_BOUND', 'srv').message).toBe('Sticker not linked to a product yet.');
    expect(scanErrorBanner('QR_VOID', 'srv').title).toBe('Sticker voided');
    expect(scanErrorBanner('QR_EMPTY', 'srv').message).toBe('This box is empty.');
    expect(scanErrorBanner('NEEDS_STICKER', 'srv').message).toBe('Loose stock is used up. Scan the box sticker.');
    expect(scanErrorBanner('STICKER_SHORT', 'srv', { remaining: '12.0000' }).message).toBe('Only 12 left in this box.');
    expect(scanErrorBanner('OVER_PICK', 'srv', { remaining: '3.0000' }).message).toBe('Only 3 more needed.');
    const s = packReducer(initialPackState, { type: 'scan_error', code: 'STICKER_SHORT', message: 'm', body: { remaining: '7' } });
    expect(s.banner?.message).toBe('Only 7 left in this box.');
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
