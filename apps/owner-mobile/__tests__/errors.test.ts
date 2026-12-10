import { ApiError, chequeActionError, errorMessage } from '../lib/api/errors';

describe('errorMessage', () => {
  it('uses friendly text for known codes', () => {
    expect(errorMessage(new ApiError(0, { code: 'NETWORK_ERROR', message: 'x' }))).toMatch(/Cannot reach the server/);
    expect(errorMessage(new ApiError(409, { code: 'STALE_VERSION', message: 'x' }))).toMatch(/changed by someone else/);
    expect(errorMessage(new ApiError(401, { code: 'SESSION_EXPIRED' }))).toMatch(/sign in again/);
  });

  it('lists missing permissions', () => {
    const e = new ApiError(403, { code: 'PERMISSION_DENIED', message: 'no', missing: ['invoice.post', 'invoice.cancel'] });
    expect(errorMessage(e)).toBe('You do not have permission to do this (needs invoice.post, invoice.cancel).');
    expect(errorMessage(new ApiError(403, { code: 'PERMISSION_DENIED' }))).toBe('You do not have permission to do this.');
  });

  it('turns validation issues into readable sentences', () => {
    const e = new ApiError(400, { message: 'Validation failed', issues: [{ path: ['items', 0, 'quantity'], message: 'Must be greater than 0' }, { path: 'customerId', message: 'Invalid uuid' }] });
    expect(e.code).toBe('VALIDATION_FAILED');
    expect(errorMessage(e)).toBe('Quantity: Must be greater than 0. Customer Id: Invalid uuid');
  });

  it('joins array messages', () => {
    expect(errorMessage(new ApiError(400, { code: 'BAD', message: ['a', 'b'] }))).toBe('a; b');
  });

  it('shows server message for business rule errors', () => {
    expect(errorMessage(new ApiError(422, { code: 'INSUFFICIENT_STOCK', message: 'Not enough stock for HAM-01' }))).toBe('Not enough stock for HAM-01');
  });

  it('hides server internals on 5xx but keeps a short reference', () => {
    const msg = errorMessage(new ApiError(500, { message: 'stack trace here', requestId: 'abcdef12-3456' }));
    expect(msg).toBe('Something went wrong on the server. Please try again. (ref abcdef12)');
    expect(msg).not.toMatch(/stack/);
  });

  it('explains routes the server does not have', () => {
    expect(errorMessage(new ApiError(404, { message: 'Cannot GET /api/v1/nothing' }))).toBe('This feature is not available on the server yet.');
  });

  it('falls back sensibly', () => {
    expect(errorMessage(new Error('boom'))).toBe('boom');
    expect(errorMessage('weird')).toBe('Something went wrong.');
    expect(errorMessage(new ApiError(418, {}))).toBe('Request failed (418)');
  });

  it('flags 4xx as client errors so idempotency keys are dropped', () => {
    expect(new ApiError(422, {}).isClientError).toBe(true);
    expect(new ApiError(500, {}).isClientError).toBe(false);
    expect(new ApiError(0, { code: 'NETWORK_ERROR' }).isClientError).toBe(false);
  });
});

describe('chequeActionError', () => {
  it('has cheque specific wording', () => {
    expect(chequeActionError(new ApiError(422, { code: 'CHEQUE_ALREADY_CLEARED', message: 'x' }))).toMatch(/already cleared/);
    expect(chequeActionError(new ApiError(500, {}))).toMatch(/Something went wrong/);
  });
});
