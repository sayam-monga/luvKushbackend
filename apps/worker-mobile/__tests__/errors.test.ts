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
  it('hides 5xx details', () => { expect(errorMessage(err(500, { message: 'boom' }))).toBe('Something went wrong on the server. Try again.'); });
});
