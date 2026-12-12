import type { StickerReconciliationRow } from '@wholesaleos/contracts';
import { ApiError } from '../lib/api/errors';
import {
  adjustEffect, boxProblem, clampQuantity, defaultBoxQuantity, initialLabelMode, initialTake, looksLikeSticker, parseStickerCode, problemMessage,
  plannedBoxProgress, reconRowView, remainingToLabel, stickerError, takeLimit, tookMessage, usualBoxFromUnits,
} from '../lib/stickers';

describe('parseStickerCode', () => {
  it('extracts the WQ code from plain, lowercase and URL forms', () => {
    expect(parseStickerCode(' WQ-000123 ')).toBe('WQ-000123');
    expect(parseStickerCode('wq-000009')).toBe('WQ-000009');
    expect(parseStickerCode('https://app.example.com/s/WQ-000123?x=1')).toBe('WQ-000123');
    expect(parseStickerCode('8901234567890')).toBe('8901234567890');
    expect(looksLikeSticker('WQ-000001')).toBe(true);
    expect(looksLikeSticker('8901234567890')).toBe(false);
  });

  it('keeps the random part of new codes and fixes typed look-alikes', () => {
    expect(parseStickerCode('WQ-000124-K7M3QX')).toBe('WQ-000124-K7M3QX');
    expect(parseStickerCode('https://x.test/s/wq-000124-k7m3qx')).toBe('WQ-000124-K7M3QX');
    expect(parseStickerCode('WQ-000124-K7M3QO')).toBe('WQ-000124-K7M3Q0');
    expect(parseStickerCode('WQ-000124-K7M3QI')).toBe('WQ-000124-K7M3Q1');
    expect(looksLikeSticker('WQ-000124-K7M3QX')).toBe(true);
  });
});

describe('label mode entry', () => {
  it('defaults to receiving and only opens shelf labeling when explicitly requested with permission', () => {
    expect(initialLabelMode(undefined, true)).toBe('RECEIVE');
    expect(initialLabelMode('RECEIVE', true)).toBe('RECEIVE');
    expect(initialLabelMode('TAG_EXISTING', true)).toBe('TAG_EXISTING');
    expect(initialLabelMode('TAG_EXISTING', false)).toBe('RECEIVE');
  });
});

describe('take quantity clamping', () => {
  it('limits to the lesser of box and need', () => {
    expect(takeLimit('50', '15')).toBe(15);
    expect(takeLimit('10', '15')).toBe(10);
    expect(takeLimit('50', undefined)).toBe(50);
    expect(takeLimit('0', '15')).toBe(0);
  });
  it('clamps, flags and rejects', () => {
    expect(clampQuantity('15', 15)).toEqual({ value: 15, capped: false });
    expect(clampQuantity('20', 15)).toEqual({ value: 15, capped: true });
    expect(clampQuantity('0', 15)).toEqual({ value: null, capped: false });
    expect(clampQuantity('-3', 15)).toEqual({ value: null, capped: false });
    expect(clampQuantity('abc', 15)).toEqual({ value: null, capped: false });
    expect(clampQuantity('', 15)).toEqual({ value: null, capped: false });
    expect(clampQuantity('2.5', 15)).toEqual({ value: 2.5, capped: false });
    expect(clampQuantity('5', 0)).toEqual({ value: null, capped: false });
  });
  it('prefills from the suggestion without exceeding the limit', () => {
    expect(initialTake('15.0000', 15)).toBe('15');
    expect(initialTake('40', 35)).toBe('35');
    expect(initialTake(undefined, 35)).toBe('35');
  });
  it('words the result', () => {
    expect(tookMessage('15.0000', '35.0000', 'PCS')).toBe('Took 15 PCS, 35 left');
  });
});

describe('label existing stock math', () => {
  it('uses the configured receiving pack and falls back to the largest non-base unit', () => {
    expect(usualBoxFromUnits([{ conversionFactor: '1' }, { conversionFactor: '50' }, { conversionFactor: '12' }])).toBe(50);
    expect(usualBoxFromUnits([{ conversionFactor: '1', isBase: true }, { conversionFactor: '50', isDefaultPack: true }, { conversionFactor: '500' }])).toBe(50);
    expect(usualBoxFromUnits([])).toBe(1);
  });
  it('counts down what is left and never goes negative', () => {
    expect(remainingToLabel(120, [])).toBe(120);
    expect(remainingToLabel(120, [{ quantity: '50' }, { quantity: '50.0000' }])).toBe(20);
    expect(remainingToLabel(120, [{ quantity: '50' }, { quantity: '50' }, { quantity: '20' }])).toBe(0);
    expect(remainingToLabel(10, [{ quantity: '12' }])).toBe(0);
    expect(remainingToLabel(0.3, [{ quantity: '0.1' }, { quantity: '0.2' }])).toBe(0);
  });
  it('prefills the usual box but no more than remains', () => {
    expect(defaultBoxQuantity(50, 120)).toBe(50);
    expect(defaultBoxQuantity(50, 20)).toBe(20);
    expect(defaultBoxQuantity(50, null)).toBe(50);
    expect(defaultBoxQuantity(50, 0)).toBe(0);
  });
  it('counts only confirmed boxes toward a valid receive target', () => {
    expect(plannedBoxProgress(4, 0)).toEqual({ target: 4, completed: 0, done: false });
    expect(plannedBoxProgress(4, 3)).toEqual({ target: 4, completed: 3, done: false });
    expect(plannedBoxProgress(4, 4)).toEqual({ target: 4, completed: 4, done: true });
    expect(plannedBoxProgress(4, 6)).toEqual({ target: 4, completed: 4, done: true });
    expect(plannedBoxProgress(0, 0)).toEqual({ target: 0, completed: 0, done: false });
    expect(plannedBoxProgress(2.5, 2)).toEqual({ target: 0, completed: 0, done: false });
  });
});

describe('error code mapping', () => {
  const e = (code: string, extra: object = {}) => new ApiError(422, { code, message: 'server text', ...extra });
  it('maps every packing and sticker code to its own copy', () => {
    expect(stickerError(e('QR_ALREADY_USED'))).toMatch(/already on a box/);
    expect(stickerError(new ApiError(404, { code: 'UNKNOWN_QR' }))).toMatch(/not registered/);
    expect(stickerError(e('TAG_EXCEEDS_STOCK', { unstickered: '20.0000' }))).toBe('Only 20 are in stock without a sticker. Lower the quantity.');
    expect(stickerError(e('WRONG_ITEM'))).toMatch(/different product/);
    expect(stickerError(e('QR_NOT_BOUND'))).toMatch(/blank/);
    expect(stickerError(e('QR_VOID'))).toMatch(/replacement/);
    expect(stickerError(e('QR_EMPTY'))).toMatch(/empty/);
    expect(stickerError(e('STICKER_SHORT', { remaining: '25.0000' }))).toBe('Only 25 left in this box. Take less, or scan another box.');
    expect(stickerError(e('OVER_PICK', { remaining: '20.0000' }))).toBe('The order needs only 20 more. Take less.');
    expect(stickerError(e('OVER_PICK'))).toMatch(/more than the order/);
    expect(stickerError(e('ALREADY_COMPLETE'))).toMatch(/fully packed/);
    expect(stickerError(e('NEEDS_STICKER', { looseAvailable: '3.0000' }))).toBe('Only 3 can be packed without a sticker. Scan the box sticker.');
    expect(stickerError(new ApiError(404, { code: 'UNKNOWN_CODE' }))).toMatch(/not a sticker or a product/);
    expect(stickerError(new ApiError(403, { code: 'PERMISSION_DENIED' }))).toMatch(/owner or a manager/);
  });
  it('falls back to the shared mapping and never uses em dashes', () => {
    expect(stickerError(new ApiError(0, { code: 'NETWORK_ERROR' }))).toMatch(/Cannot reach the server/);
    expect(stickerError(new Error('boom'))).toBe('boom');
    for (const c of ['QR_ALREADY_USED', 'UNKNOWN_QR', 'WRONG_ITEM', 'QR_VOID', 'ALREADY_COMPLETE']) expect(stickerError(e(c))).not.toMatch(/—/);
  });
});

describe('boxProblem', () => {
  const lines = [{ productId: 'p1', pickedBase: '0', baseQuantity: '15' }, { productId: 'p2', pickedBase: '5', baseQuantity: '5' }];
  it('screens a box before asking how many to take', () => {
    expect(boxProblem({ status: 'BLANK', productId: null }, lines)).toBe('QR_NOT_BOUND');
    expect(boxProblem({ status: 'VOID', productId: 'p1' }, lines)).toBe('QR_VOID');
    expect(boxProblem({ status: 'EMPTY', productId: 'p1' }, lines)).toBe('QR_EMPTY');
    expect(boxProblem({ status: 'ACTIVE', productId: 'p9' }, lines)).toBe('WRONG_ITEM');
    expect(boxProblem({ status: 'ACTIVE', productId: 'p2' }, lines)).toBe('ALREADY_COMPLETE');
    expect(boxProblem({ status: 'ACTIVE', productId: 'p1' }, lines)).toBeNull();
    expect(problemMessage('QR_VOID')).toMatch(/voided/);
  });
});

describe('reconciliation rows', () => {
  const row = (o: Partial<StickerReconciliationRow>): StickerReconciliationRow => ({
    productId: 'p', sku: 'HAM-01', productName: 'Hammer', baseUnit: 'PCS', physical: '120.0000', stickered: '50.0000', inOpenOrders: '0.0000', unstickered: '70.0000', ...o,
  });
  it('formats quantities with units', () => {
    const v = reconRowView(row({}));
    expect(v).toMatchObject({ physical: '120 PCS', labelled: '50 PCS', toLabel: '70 PCS', done: false, summary: '120 PCS in stock · 50 labelled' });
  });
  it('mentions open orders only when there are some and marks finished products', () => {
    expect(reconRowView(row({ inOpenOrders: '5.0000' })).summary).toBe('120 PCS in stock · 50 labelled · 5 in orders');
    expect(reconRowView(row({ unstickered: '0.0000' })).done).toBe(true);
    expect(reconRowView(row({ physical: '1234567.5000', unstickered: '0' })).physical).toBe('12,34,567.5 PCS');
  });
});

describe('adjustEffect', () => {
  it('explains the stock change', () => {
    expect(adjustEffect('50.0000', 45, 'PCS')).toBe('Stock will go down by 5 PCS (50 to 45).');
    expect(adjustEffect('35.0000', 50, 'PCS')).toBe('Stock will go up by 15 PCS (35 to 50).');
    expect(adjustEffect('50', 50, 'PCS')).toBe('No change to stock.');
  });
});
