import { ApiError, errorMessage, openLinesFromError } from '../lib/api/errors';

const err = (status: number, body: Record<string, unknown>) => new ApiError(status, body);

describe('error-code mapping', () => {
  it('keeps server wording for WRONG_ITEM and OVER_PICK', () => {
    expect(errorMessage(err(422, { code: 'WRONG_ITEM', message: 'Hinge is not on this order' }))).toBe('Hinge is not on this order');
    expect(errorMessage(err(422, { code: 'OVER_PICK', message: 'Only 1 more BOX needed' }))).toBe('Only 1 more BOX needed');
  });
  it('maps plain-language messages', () => {
    expect(errorMessage(err(422, { code: 'ALREADY_COMPLETE', message: 'x' }))).toMatch(/already fully packed/);
    expect(errorMessage(err(404, { code: 'UNKNOWN_CODE', message: 'x' }))).toMatch(/does not match any product/);
    expect(errorMessage(err(422, { code: 'NOTHING_PACKED', message: 'x' }))).toMatch(/Nothing has been packed/);
    expect(errorMessage(err(403, { code: 'NOT_YOUR_ORDER', message: 'x' }))).toMatch(/Someone else/);
    expect(errorMessage(err(422, { code: 'ORDER_NOT_PACKABLE', message: 'x' }))).toMatch(/no longer be packed/);
    expect(errorMessage(err(422, { code: 'ORDER_NOT_BEING_PACKED', message: 'x' }))).toMatch(/Start packing/);
    expect(errorMessage(err(0, { code: 'NETWORK_ERROR' }))).toMatch(/Cannot reach/);
  });
  it('ORDER_BEING_PACKED names the picker', () => {
    expect(errorMessage(err(409, { code: 'ORDER_BEING_PACKED', message: 'm', picker: 'Asha' }))).toBe('Asha is already packing this order.');
  });
  it('INCOMPLETE_ORDER exposes the open lines', () => {
    const open = [{ itemId: 'i', sku: 'S', description: 'D', needed: '2.0000', unit: 'BOX' }];
    const e = err(422, { code: 'INCOMPLETE_ORDER', message: '1 item is not packed yet', open });
    expect(openLinesFromError(e)).toEqual(open);
    expect(errorMessage(e)).toBe('Not finished: 1 line still open.');
  });
  it('maps the sticker codes', () => {
    expect(errorMessage(err(404, { code: 'UNKNOWN_QR', message: 'x' }))).toMatch(/not registered/);
    expect(errorMessage(err(422, { code: 'QR_NOT_BOUND', message: 'x' }))).toMatch(/not linked to a product/);
    expect(errorMessage(err(422, { code: 'QR_VOID', message: 'x' }))).toMatch(/voided/);
    expect(errorMessage(err(422, { code: 'QR_EMPTY', message: 'x' }))).toMatch(/empty/);
    expect(errorMessage(err(422, { code: 'NEEDS_STICKER', message: 'x' }))).toMatch(/Scan the box sticker/);
    expect(errorMessage(err(422, { code: 'PRODUCT_INACTIVE', message: 'x' }))).toMatch(/switched off/);
    expect(errorMessage(err(422, { code: 'REPLACEMENT_NOT_BLANK', message: 'x' }))).toMatch(/already in use/);
  });
  it('STICKER_SHORT and OVER_PICK use the remaining figure', () => {
    expect(errorMessage(err(422, { code: 'STICKER_SHORT', message: 'Only 12 left in this box', remaining: '12.0000' }))).toBe('Only 12 left in this box.');
    expect(errorMessage(err(422, { code: 'OVER_PICK', message: 'Only 3 more needed', remaining: '3.0000' }))).toBe('Only 3 more needed.');
  });
  it('QR_ALREADY_USED says which product and how much is left', () => {
    expect(errorMessage(err(422, { code: 'QR_ALREADY_USED', message: 'm', status: 'ACTIVE', productName: 'Auto Hinge', remainingQty: '35.0000' })))
      .toBe('This sticker is already on Auto Hinge, 35 left in the box. Take a fresh blank one.');
    expect(errorMessage(err(422, { code: 'QR_ALREADY_USED', message: 'm', status: 'VOID' }))).toMatch(/voided/);
    expect(errorMessage(err(422, { code: 'QR_ALREADY_USED', message: 'm' }))).toMatch(/already in use/);
  });
  it('hides 5xx details', () => { expect(errorMessage(err(500, { message: 'boom' }))).toBe('Something went wrong on the server. Try again.'); });
});
