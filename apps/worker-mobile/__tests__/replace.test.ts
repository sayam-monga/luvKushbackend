import { checkNewSticker, checkOldSticker, initialReplace, replaceReducer, type ReplaceState } from '../lib/replace';
import type { QrView } from '@wholesaleos/contracts';

const view = (over: Partial<QrView>): QrView => ({ id: 'i', code: 'WQ-1', status: 'ACTIVE', productId: 'p', sku: 'S', productName: 'Hinge', baseUnit: 'PCS', usualBoxQty: '50', initialQty: '50', remainingQty: '35', boundAt: null, boundByName: null, bindMode: null, voidReason: null, replacedBy: null, ...over });

describe('replace damaged sticker', () => {
  it('the old sticker must be on a box', () => {
    expect(checkOldSticker(view({ status: 'ACTIVE' }))).toBeNull();
    expect(checkOldSticker(view({ status: 'EMPTY' }))).toBeNull();
    expect(checkOldSticker(view({ status: 'BLANK' }))?.code).toBe('NOTHING_TO_REPLACE');
    expect(checkOldSticker(view({ status: 'VOID' }))?.code).toBe('QR_ALREADY_VOID');
  });
  it('the new sticker must be a different, blank one', () => {
    expect(checkNewSticker(view({ code: 'WQ-2', status: 'BLANK' }), 'WQ-1')).toBeNull();
    expect(checkNewSticker(view({ code: 'WQ-1', status: 'BLANK' }), 'WQ-1')?.code).toBe('SAME_STICKER');
    expect(checkNewSticker(view({ code: 'WQ-2', status: 'ACTIVE' }), 'WQ-1')?.code).toBe('REPLACEMENT_NOT_BLANK');
  });
  it('steps: old, new, confirm, done; back goes one step', () => {
    let s: ReplaceState = initialReplace;
    expect(replaceReducer(s, { type: 'new_ok', code: 'WQ-2' })).toBe(s); // cannot skip the old sticker
    s = replaceReducer(s, { type: 'old_ok', view: view({}) });
    expect(s.step).toBe('new');
    s = replaceReducer(s, { type: 'new_ok', code: 'WQ-2' });
    expect([s.step, s.newCode]).toEqual(['confirm', 'WQ-2']);
    s = replaceReducer(s, { type: 'back' });
    expect([s.step, s.newCode]).toEqual(['new', null]);
    s = replaceReducer(replaceReducer(s, { type: 'new_ok', code: 'WQ-2' }), { type: 'done' });
    expect(s.step).toBe('done');
    expect(replaceReducer(s, { type: 'reset' })).toEqual(initialReplace);
  });
});
