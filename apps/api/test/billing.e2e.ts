import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'crypto';
import { financialYear, today } from '../src/common/dates';
import { addUser, apiFor, createApp, createHandle, enableGst, registerTenant, Session } from './helpers';

let app: INestApplication;
beforeAll(async () => { app = await createApp(); });
afterAll(async () => { await app.close(); });

const FY = financialYear(today());

async function setup(opts: { stock?: string; gst?: boolean } = {}) {
  const s = await registerTenant(app);
  if (opts.gst !== false) await enableGst(s);
  const h = await createHandle(s); // PCS ₹12, BOX(50) ₹500, GST 18%
  await s.api.post('/inventory/adjustments', { productId: h.product.id, unitId: h.pcs, operation: 'OPENING', quantity: opts.stock ?? '1000' }).expect(201);
  const cust = (await s.api.post('/customers', { name: 'Sharma Hardware', paymentTermsDays: 30 }).expect(201)).body;
  return { s, ...h, cust };
}
const bill = (s: Session, customerId: string, items: object[], post = true) => s.api.post('/invoices', { customerId, items, post });
const pay = (s: Session, body: object) => s.api.post('/payments', body);
const ledger = async (s: Session, id: string) => (await s.api.get(`/customers/${id}/ledger`).expect(200)).body;
const invoice = async (s: Session, id: string) => (await s.api.get(`/invoices/${id}`).expect(200)).body;

describe('Billing: create bill → collect → ledger', () => {
  it('full happy path with cash and cheque', async () => {
    const { s, product, box, pcs, cust } = await setup();

    // Bill: 2 boxes @ 500 = 1000 + 18% GST = 1180
    const inv = (await bill(s, cust.id, [{ productId: product.id, unitId: box, quantity: '2' }]).expect(201)).body;
    expect(inv).toMatchObject({
      status: 'POSTED', paymentStatus: 'UNPAID', number: `INV/${FY}/00001`, isInterState: false,
      taxableTotal: '1000.0000', cgstTotal: '90.0000', sgstTotal: '90.0000', grandTotal: '1180.0000', balanceDue: '1180.0000',
    });
    expect(inv.items[0]).toMatchObject({ unitCode: 'BOX', priceSource: 'DEFAULT', hsnCode: null });
    // Stock: 1000 - 100 pcs
    expect((await s.api.get(`/inventory/stock?search=${product.sku}`)).body.items[0].physicalQty).toBe('900.0000');

    // Second bill so FIFO has something to choose
    const inv2 = (await bill(s, cust.id, [{ productId: product.id, unitId: pcs, quantity: '10' }]).expect(201)).body; // 120 + 21.60 = 141.60 → 142
    expect(inv2).toMatchObject({ number: `INV/${FY}/00002`, grandTotal: '142.0000', roundOff: '0.4000' });

    // Cash ₹500: goes to the oldest bill first
    const cash = (await pay(s, { customerId: cust.id, amount: '500', method: 'CASH' }).expect(201)).body;
    expect(cash).toMatchObject({ number: `RCPT/${FY}/00001`, allocatedAmount: '500.0000', unallocatedAmount: '0.0000' });
    expect(cash.allocations).toEqual([{ invoiceId: inv.id, invoiceNumber: inv.number, amount: '500.0000' }]);
    expect((await invoice(s, inv.id))).toMatchObject({ paymentStatus: 'PARTIAL', amountPaid: '500.0000', balanceDue: '680.0000' });

    // Cheque ₹1000: clears bill 1 (680) then bill 2 (142), 178 left as advance
    const chq = (await pay(s, { customerId: cust.id, amount: '1000', method: 'CHEQUE', reference: '004512', bankName: 'HDFC' }).expect(201)).body;
    expect(chq.allocations.map((a: { amount: string }) => a.amount)).toEqual(['680.0000', '142.0000']);
    expect(chq.unallocatedAmount).toBe('178.0000');
    expect((await invoice(s, inv.id)).paymentStatus).toBe('PAID');

    const l = await ledger(s, cust.id);
    expect(l.entries.map((e: { type: string; debit: string; credit: string; balance: string }) => [e.type, e.debit, e.credit, e.balance])).toEqual([
      ['INVOICE', '1180.0000', '0.0000', '1180.0000'],
      ['INVOICE', '142.0000', '0.0000', '1322.0000'],
      ['PAYMENT', '0.0000', '500.0000', '822.0000'],
      ['PAYMENT', '0.0000', '1000.0000', '-178.0000'],
    ]);
    expect(l.closingBalance).toBe('-178.0000');
    expect(l.entries[3].documentNumber).toBe(chq.number);

    // Next bill auto-uses the ₹178 advance
    const inv3 = (await bill(s, cust.id, [{ productId: product.id, unitId: pcs, quantity: '20' }]).expect(201)).body; // 240 + 43.2 = 283.2 → 283
    expect(inv3).toMatchObject({ grandTotal: '283.0000', amountPaid: '178.0000', balanceDue: '105.0000', paymentStatus: 'PARTIAL' });

    const out = (await s.api.get(`/customers/${cust.id}/outstanding`).expect(200)).body;
    expect(out).toMatchObject({ balance: '105.0000', unallocatedCredit: '0.0000', overdueAmount: '0.0000' });
    expect(out.openInvoices.map((i: { id: string }) => i.id)).toEqual([inv3.id]);

    // Books balance
    const tb = (await s.api.get('/accounting/trial-balance').expect(200)).body;
    expect(tb.balanced).toBe(true);
    const acct = (code: string) => tb.accounts.find((a: { code: string }) => a.code === code);
    expect(acct('1000').debit).toBe('500.0000');   // cash
    expect(acct('1020').debit).toBe('1000.0000');  // cheque still in hand, not yet in bank
    expect(acct('1010').debit).toBe('0.0000');
    expect(acct('1100').debit).toBe('105.0000');   // receivable
  });

  it('bounced cheque re-opens the bills and debits the ledger back', async () => {
    const { s, product, box, cust } = await setup();
    const inv = (await bill(s, cust.id, [{ productId: product.id, unitId: box, quantity: '1' }]).expect(201)).body; // 590
    const chq = (await pay(s, { customerId: cust.id, amount: '590', method: 'CHEQUE', reference: '778899' }).expect(201)).body;
    expect((await invoice(s, inv.id)).paymentStatus).toBe('PAID');

    const bounced = (await s.api.post(`/payments/${chq.id}/reverse`, { reason: 'Insufficient funds', bounced: true }).expect(200)).body;
    expect(bounced).toMatchObject({ status: 'BOUNCED', allocations: [], unallocatedAmount: '0.0000' });
    expect((await invoice(s, inv.id))).toMatchObject({ paymentStatus: 'UNPAID', balanceDue: '590.0000' });
    const l = await ledger(s, cust.id);
    expect(l.entries.map((e: { type: string }) => e.type)).toEqual(['INVOICE', 'PAYMENT', 'PAYMENT_REVERSED']);
    expect(l.closingBalance).toBe('590.0000');
    expect(l.entries[2].description).toContain('778899 bounced');
    await s.api.post(`/payments/${chq.id}/reverse`, { reason: 'again' }).expect(422);
    const cash = (await pay(s, { customerId: cust.id, amount: '10', method: 'CASH' }).expect(201)).body;
    expect((await s.api.post(`/payments/${cash.id}/reverse`, { reason: 'typo', bounced: true }).expect(400)).body.code).toBe('NOT_A_CHEQUE');
  });

  it('cancelling a paid bill returns stock and turns the payment into an advance', async () => {
    const { s, product, pcs, cust } = await setup({ stock: '100' });
    const inv = (await bill(s, cust.id, [{ productId: product.id, unitId: pcs, quantity: '10' }]).expect(201)).body; // 142
    await pay(s, { customerId: cust.id, amount: '142', method: 'UPI', reference: 'UPI123' }).expect(201);
    const cancelled = (await s.api.post(`/invoices/${inv.id}/cancel`, { reason: 'Wrong customer' }).expect(200)).body;
    expect(cancelled).toMatchObject({ status: 'CANCELLED', amountPaid: '0.0000', balanceDue: '0.0000', cancelReason: 'Wrong customer' });
    expect((await s.api.get(`/inventory/stock?search=${product.sku}`)).body.items[0].physicalQty).toBe('100.0000');
    const out = (await s.api.get(`/customers/${cust.id}/outstanding`)).body;
    expect(out).toMatchObject({ balance: '-142.0000', unallocatedCredit: '142.0000' });
    await s.api.post(`/invoices/${inv.id}/cancel`, { reason: 'twice' }).expect(422);
  });

  it('drafts can be edited and deleted; posted bills cannot', async () => {
    const { s, product, pcs, box, cust } = await setup();
    const d = (await bill(s, cust.id, [{ productId: product.id, unitId: pcs, quantity: '1' }], false).expect(201)).body;
    expect(d).toMatchObject({ status: 'DRAFT', number: null, balanceDue: '0.0000' });
    expect((await s.api.get('/inventory/stock')).body.items[0].physicalQty).toBe('1000.0000'); // drafts don't move stock
    const edited = (await s.api.put(`/invoices/${d.id}`, { version: 1, items: [{ productId: product.id, unitId: box, quantity: '1' }] }).expect(200)).body;
    expect(edited.grandTotal).toBe('590.0000');
    await s.api.put(`/invoices/${d.id}`, { version: 1, items: [{ productId: product.id, unitId: pcs, quantity: '1' }] }).expect(409);
    const posted = (await s.api.post(`/invoices/${d.id}/post`).expect(200)).body;
    expect(posted.number).toBe(`INV/${FY}/00001`);
    await s.api.put(`/invoices/${d.id}`, { version: posted.version, items: [{ productId: product.id, unitId: pcs, quantity: '1' }] }).expect(422);
    await s.api.delete(`/invoices/${d.id}`).expect(422);
    const d2 = (await bill(s, cust.id, [{ productId: product.id, unitId: pcs, quantity: '1' }], false).expect(201)).body;
    await s.api.delete(`/invoices/${d2.id}`).expect(204);
  });

  it('insufficient stock blocks posting and consumes no invoice number', async () => {
    const { s, product, box, pcs, cust } = await setup({ stock: '60' });
    const r = await bill(s, cust.id, [{ productId: product.id, unitId: box, quantity: '2' }]).expect(422); // needs 100
    expect(r.body.code).toBe('INSUFFICIENT_STOCK');
    expect((await s.api.get('/invoices')).body.total).toBe(0);
    const ok = (await bill(s, cust.id, [{ productId: product.id, unitId: pcs, quantity: '60' }]).expect(201)).body;
    expect(ok.number).toBe(`INV/${FY}/00001`); // gap-free
  });

  it('applies the customer price, and only permitted users can override it', async () => {
    const { s, product, box, cust } = await setup();
    await s.api.put(`/customers/${cust.id}/prices`, { items: [{ productId: product.id, unitId: box, price: '450' }] }).expect(200);
    const inv = (await bill(s, cust.id, [{ productId: product.id, unitId: box, quantity: '1' }], false).expect(201)).body;
    expect(inv.items[0]).toMatchObject({ unitPrice: '450.0000', priceSource: 'CUSTOMER_PRODUCT' });

    const sales = await addUser(app, s, 'SALES');
    const denied = await bill(sales, cust.id, [{ productId: product.id, unitId: box, quantity: '1', unitPrice: '400' }], false).expect(403);
    expect(denied.body.code).toBe('PRICE_OVERRIDE_DENIED');
    const owner = (await bill(s, cust.id, [{ productId: product.id, unitId: box, quantity: '1', unitPrice: '400' }], false).expect(201)).body;
    expect(owner.items[0]).toMatchObject({ unitPrice: '400.0000', priceSource: 'MANUAL_OVERRIDE' });
    const audit = (await s.api.get(`/audit-logs?entityType=invoice&entityId=${owner.id}`)).body.items;
    expect(audit.map((a: { action: string }) => a.action)).toContain('price.override');
  });

  it('uses IGST for an out-of-state customer (state from GSTIN)', async () => {
    const s = await registerTenant(app);
    const { product, pcs } = await createHandle(s);
    await s.api.post('/inventory/adjustments', { productId: product.id, unitId: pcs, operation: 'OPENING', quantity: '100' }).expect(201);
    // Tenant has no state code: falls back to intra-state. Give the tenant one via a new tenant registration instead
    const s2res = await apiFor(app).post('/auth/register-tenant', { businessName: 'Delhi Co', slug: `delhi-${randomUUID().slice(0, 6)}`, ownerName: 'Owner', email: `d-${randomUUID().slice(0, 6)}@example.test`, password: 'correct-horse-battery', stateCode: '07' }).expect(201);
    const s2 = { ...s, api: apiFor(app, s2res.body.accessToken) };
    await enableGst(s2);
    const h2 = await createHandle(s2 as Session);
    await s2.api.post('/inventory/adjustments', { productId: h2.product.id, unitId: h2.pcs, operation: 'OPENING', quantity: '100' }).expect(201);
    const up = (await s2.api.post('/customers', { name: 'Lucknow Traders', gstin: '09AAACL1234A1Z5' }).expect(201)).body;
    const local = (await s2.api.post('/customers', { name: 'Delhi Traders', gstin: '07AAACL1234A1Z5' }).expect(201)).body;
    const a = (await bill(s2 as Session, up.id, [{ productId: h2.product.id, unitId: h2.pcs, quantity: '10' }]).expect(201)).body;
    expect(a).toMatchObject({ isInterState: true, igstTotal: '21.6000', cgstTotal: '0.0000' });
    expect(a.customer.stateCode).toBe('09');
    const b = (await bill(s2 as Session, local.id, [{ productId: h2.product.id, unitId: h2.pcs, quantity: '10' }]).expect(201)).body;
    expect(b).toMatchObject({ isInterState: false, cgstTotal: '10.8000', sgstTotal: '10.8000' });
  });

  it('has no credit limit: large bills post without warnings', async () => {
    const { s, product, box, cust } = await setup();
    const inv = (await bill(s, cust.id, [{ productId: product.id, unitId: box, quantity: '19' }]).expect(201)).body;
    expect(inv).toMatchObject({ status: 'POSTED', warnings: [] });
    expect((await s.api.get(`/customers/${cust.id}`)).body.creditLimit).toBeUndefined();
  });

  it('cheque lifecycle: in hand → deposited → cleared into bank', async () => {
    const { s, product, box, cust } = await setup();
    await bill(s, cust.id, [{ productId: product.id, unitId: box, quantity: '1' }]).expect(201); // 590
    const chq = (await pay(s, { customerId: cust.id, amount: '590', method: 'CHEQUE', reference: '100200', bankName: 'SBI', chequeDate: '2027-01-15' }).expect(201)).body;
    expect(chq).toMatchObject({ chequeStatus: 'IN_HAND', depositedOn: null, clearedOn: null, chequeDate: '2027-01-15' });
    // Post-dated: cannot clear before the date on the cheque
    expect((await s.api.post(`/payments/${chq.id}/clear`, {}).expect(422)).body.code).toBe('POST_DATED_CHEQUE');
    await s.api.post(`/payments/${chq.id}/clear`, { date: '2027-01-15' }).expect(200);
    await s.api.post(`/payments/${chq.id}/reverse`, { reason: 'test reset' }).expect(200);
    const chq2 = (await pay(s, { customerId: cust.id, amount: '590', method: 'CHEQUE', reference: '100201', bankName: 'SBI' }).expect(201)).body;
    Object.assign(chq, chq2);
    // The customer's dues go down as soon as the cheque is received
    expect((await ledger(s, cust.id)).closingBalance).toBe('0.0000');
    const tb = async () => Object.fromEntries((await s.api.get('/accounting/trial-balance')).body.accounts.map((a: { code: string; debit: string }) => [a.code, a.debit]));
    expect((await tb())['1020']).toBe('590.0000');

    let dash = (await s.api.get('/dashboard/summary')).body;
    expect(dash).toMatchObject({ chequesInHandAmount: '590.0000', chequesInHandCount: 1 });
    expect((await s.api.get('/payments?chequeStatus=IN_HAND')).body.total).toBe(1);

    const dep = (await s.api.post(`/payments/${chq.id}/deposit`, {}).expect(200)).body;
    expect(dep.chequeStatus).toBe('DEPOSITED');
    await s.api.post(`/payments/${chq.id}/deposit`, {}).expect(422);
    expect((await s.api.get('/dashboard/summary')).body.chequesInHandCount).toBe(1); // deposited but not cleared still counts

    const clr = (await s.api.post(`/payments/${chq.id}/clear`, {}).expect(200)).body;
    expect(clr.chequeStatus).toBe('CLEARED');
    expect(clr.clearedOn).not.toBeNull();
    const after = await tb();
    expect([after['1020'], after['1010']]).toEqual(['0.0000', '590.0000']);
    dash = (await s.api.get('/dashboard/summary')).body;
    expect(dash).toMatchObject({ chequesInHandAmount: '0.0000', chequesInHandCount: 0 });
    // Customer ledger is unaffected by clearance (it is a bank movement)
    expect((await ledger(s, cust.id)).entries).toHaveLength(4); // bill, receipt, reversal, new receipt: clearing adds nothing

    // A cleared cheque can't "bounce"; a wrong entry can still be reversed, undoing bank and receipt
    expect((await s.api.post(`/payments/${chq.id}/reverse`, { reason: 'late bounce', bounced: true }).expect(422)).body.code).toBe('CHEQUE_ALREADY_CLEARED');
    await s.api.post(`/payments/${chq.id}/reverse`, { reason: 'Entered for wrong customer' }).expect(200);
    const fin = await tb();
    expect([fin['1020'], fin['1010'], fin['1100']]).toEqual(['0.0000', '0.0000', '590.0000']);
    expect((await s.api.get('/accounting/trial-balance')).body.balanced).toBe(true);
  });

  it('a deposited cheque can bounce; cash cannot be deposited', async () => {
    const { s, product, box, cust } = await setup();
    await bill(s, cust.id, [{ productId: product.id, unitId: box, quantity: '1' }]).expect(201);
    const chq = (await pay(s, { customerId: cust.id, amount: '590', method: 'CHEQUE', reference: '5555' }).expect(201)).body;
    await s.api.post(`/payments/${chq.id}/deposit`, {}).expect(200);
    const b = (await s.api.post(`/payments/${chq.id}/reverse`, { reason: 'Signature mismatch', bounced: true }).expect(200)).body;
    expect(b).toMatchObject({ status: 'BOUNCED', chequeStatus: 'BOUNCED' });
    expect((await ledger(s, cust.id)).closingBalance).toBe('590.0000');
    await s.api.post(`/payments/${chq.id}/clear`, {}).expect(422);
    const cash = (await pay(s, { customerId: cust.id, amount: '10', method: 'CASH' }).expect(201)).body;
    expect(cash.chequeStatus).toBeNull();
    await s.api.post(`/payments/${cash.id}/deposit`, {}).expect(400);
  });
});

describe('Opening balances (migrating existing customers)', () => {
  it('receivable opening balance is collected before newer bills', async () => {
    const { s, product, pcs, cust } = await setup();
    const ob = (await s.api.post(`/customers/${cust.id}/opening-balance`, { amount: '2500', asOf: '2026-04-01' }).expect(201)).body;
    expect(ob.number).toBe(`OB/${cust.code}`);
    await s.api.post(`/customers/${cust.id}/opening-balance`, { amount: '100', asOf: '2026-04-01' }).expect(409);
    const inv = (await bill(s, cust.id, [{ productId: product.id, unitId: pcs, quantity: '10' }]).expect(201)).body; // 142
    const p = (await pay(s, { customerId: cust.id, amount: '2600', method: 'CASH' }).expect(201)).body;
    expect(p.allocations).toEqual([
      { invoiceId: ob.documentId, invoiceNumber: ob.number, amount: '2500.0000' },
      { invoiceId: inv.id, invoiceNumber: inv.number, amount: '100.0000' },
    ]);
    const l = await ledger(s, cust.id);
    expect(l.entries[0]).toMatchObject({ type: 'OPENING_BALANCE', date: '2026-04-01', debit: '2500.0000' });
    expect(l.closingBalance).toBe('42.0000');
    // Statement for a period carries the earlier balance forward as opening
    const period = (await s.api.get(`/customers/${cust.id}/ledger?from=2026-04-02`).expect(200)).body;
    expect(period.openingBalance).toBe('2500.0000');
    expect((await s.api.get('/invoices')).body.items.find((i: { id: string }) => i.id === ob.documentId)).toBeDefined();
  });

  it('advance opening balance is applied to the first bill', async () => {
    const { s, product, pcs, cust } = await setup();
    await s.api.post(`/customers/${cust.id}/opening-balance`, { amount: '-100', asOf: '2026-04-01' }).expect(201);
    const inv = (await bill(s, cust.id, [{ productId: product.id, unitId: pcs, quantity: '10' }]).expect(201)).body;
    expect(inv).toMatchObject({ amountPaid: '100.0000', balanceDue: '42.0000' });
    const dash = (await s.api.get('/dashboard/summary').expect(200)).body;
    expect(dash.todayCollections).toBe('0.0000'); // opening advance is not a collection
  });
});

describe('Allocation rules, safety and access', () => {
  it('explicit allocations are validated', async () => {
    const { s, product, pcs, cust } = await setup();
    const inv = (await bill(s, cust.id, [{ productId: product.id, unitId: pcs, quantity: '10' }]).expect(201)).body; // 142
    expect((await pay(s, { customerId: cust.id, amount: '200', method: 'CASH', allocations: [{ invoiceId: inv.id, amount: '150' }] }).expect(422)).body.code).toBe('ALLOCATION_EXCEEDS_DUE');
    expect((await pay(s, { customerId: cust.id, amount: '100', method: 'CASH', allocations: [{ invoiceId: inv.id, amount: '120' }] }).expect(422)).body.code).toBe('ALLOCATION_EXCEEDS_PAYMENT');
    expect((await pay(s, { customerId: cust.id, amount: '100', method: 'CHEQUE' }).expect(400)).body.issues[0].path).toBe('reference');
    // Partial explicit allocation leaves the rest as advance; then apply it later
    const p = (await pay(s, { customerId: cust.id, amount: '100', method: 'CASH', allocations: [{ invoiceId: inv.id, amount: '40' }] }).expect(201)).body;
    expect(p.unallocatedAmount).toBe('60.0000');
    const applied = (await s.api.post(`/payments/${p.id}/allocate`, {}).expect(200)).body;
    expect(applied.unallocatedAmount).toBe('0.0000');
    expect((await invoice(s, inv.id)).amountPaid).toBe('100.0000');
    expect((await s.api.post(`/payments/${p.id}/allocate`, {}).expect(422)).body.code).toBe('NOTHING_TO_ALLOCATE');
  });

  it('retried payment with the same Idempotency-Key is recorded once', async () => {
    const { s, cust } = await setup();
    const key = randomUUID();
    const body = { customerId: cust.id, amount: '250', method: 'CASH' };
    const rs = await Promise.all([1, 2, 3].map(() => s.api.post('/payments', body).set('idempotency-key', key)));
    expect(new Set(rs.map((r) => r.body.id)).size).toBe(1);
    expect((await s.api.get('/payments')).body.total).toBe(1);
    expect((await ledger(s, cust.id)).closingBalance).toBe('-250.0000');
  });

  it('concurrent payments never over-pay a bill', async () => {
    const { s, product, pcs, cust } = await setup();
    const inv = (await bill(s, cust.id, [{ productId: product.id, unitId: pcs, quantity: '10' }]).expect(201)).body; // 142
    const rs = await Promise.all(Array.from({ length: 5 }, () => pay(s, { customerId: cust.id, amount: '100', method: 'CASH', allocations: [{ invoiceId: inv.id, amount: '100' }] })));
    expect(rs.filter((r) => r.status === 201)).toHaveLength(1);
    expect((await invoice(s, inv.id)).amountPaid).toBe('100.0000');
  });

  it('a draft posted twice concurrently posts once', async () => {
    const { s, product, pcs, cust } = await setup();
    const d = (await bill(s, cust.id, [{ productId: product.id, unitId: pcs, quantity: '5' }], false).expect(201)).body;
    const rs = await Promise.all([1, 2, 3].map(() => s.api.post(`/invoices/${d.id}/post`)));
    expect(rs.map((r) => r.status).sort()).toEqual([200, 422, 422]);
    expect((await s.api.get('/inventory/stock')).body.items[0].physicalQty).toBe('995.0000');
  });

  it('isolates tenants and restricts roles', async () => {
    const { s, product, pcs, cust } = await setup();
    const inv = (await bill(s, cust.id, [{ productId: product.id, unitId: pcs, quantity: '1' }]).expect(201)).body;
    const other = await registerTenant(app);
    await other.api.get(`/invoices/${inv.id}`).expect(404);
    await other.api.get(`/customers/${cust.id}/ledger`).expect(404);
    await other.api.post('/payments', { customerId: cust.id, amount: '1', method: 'CASH' }).expect(404);
    await other.api.post(`/invoices/${inv.id}/cancel`, { reason: 'hostile' }).expect(404);
    const worker = await addUser(app, s, 'WAREHOUSE_WORKER', 'worker-android');
    await worker.api.get('/invoices').expect(403);
    await worker.api.get('/payments').expect(403);
    await worker.api.get(`/customers/${cust.id}/ledger`).expect(403);
    const sales = await addUser(app, s, 'SALES');
    await sales.api.post(`/invoices/${inv.id}/cancel`, { reason: 'not allowed' }).expect(403);
    const p = (await pay(sales, { customerId: cust.id, amount: '14', method: 'CASH' }).expect(201)).body;
    await sales.api.post(`/payments/${p.id}/reverse`, { reason: 'not allowed' }).expect(403);
  });

  it('reports: outstanding and dashboard agree with the ledger', async () => {
    const { s, product, box, cust } = await setup();
    const other = (await s.api.post('/customers', { name: 'Gupta Furniture' }).expect(201)).body;
    await bill(s, cust.id, [{ productId: product.id, unitId: box, quantity: '1' }]).expect(201);   // 590
    await bill(s, other.id, [{ productId: product.id, unitId: box, quantity: '2' }]).expect(201);  // 1180
    await pay(s, { customerId: other.id, amount: '180', method: 'CASH' }).expect(201);
    const rep = (await s.api.get('/reports/outstanding').expect(200)).body;
    expect(rep.map((r: { customerName: string; balance: string }) => [r.customerName, r.balance])).toEqual([['Gupta Furniture', '1000.0000'], ['Sharma Hardware', '590.0000']]);
    const dash = (await s.api.get('/dashboard/summary').expect(200)).body;
    expect(dash).toMatchObject({ todaySales: '1770.0000', todayCollections: '180.0000', totalReceivable: '1590.0000', overdueReceivable: '0.0000' });
    expect(dash.recentInvoices).toHaveLength(2);
  });

  it('the database refuses unbalanced or edited journal entries', async () => {
    const { s, product, pcs, cust } = await setup();
    await bill(s, cust.id, [{ productId: product.id, unitId: pcs, quantity: '1' }]).expect(201);
    const raw = new PrismaClient();
    try {
      await expect(raw.journalLine.updateMany({ where: { tenantId: s.tenantId }, data: { debit: 1 } })).rejects.toThrow(/append-only/);
      await expect(raw.journalEntry.deleteMany({ where: { tenantId: s.tenantId } })).rejects.toThrow(/append-only/);
      const acct = await raw.account.findFirstOrThrow({ where: { tenantId: s.tenantId, systemKey: 'CASH' } });
      await expect(raw.journalEntry.create({ data: {
        tenantId: s.tenantId, number: 'HACK', entryDate: new Date(), narration: 'x', sourceType: 'X',
        lines: { create: [{ tenantId: s.tenantId, accountId: acct.id, debit: 10, entryDate: new Date() }] },
      } })).rejects.toThrow(/unbalanced/);
    } finally { await raw.$disconnect(); }
  });
});

describe('Dashboard receivable', () => {
  it('does not net advances against what other customers owe', async () => {
    const { s, product, pcs, cust } = await setup();
    const adv = (await s.api.post('/customers', { name: 'Advance Payer' }).expect(201)).body;
    await bill(s, cust.id, [{ productId: product.id, unitId: pcs, quantity: '10' }]).expect(201); // 142 owed
    await pay(s, { customerId: adv.id, amount: '1000', method: 'CASH' }).expect(201);              // 1000 advance
    expect((await s.api.get('/dashboard/summary')).body).toMatchObject({ totalReceivable: '142.0000', advancesHeld: '1000.0000' });
  });
  it('validation errors carry a code', async () => {
    const { s } = await setup();
    expect((await s.api.post('/customers', { name: '' }).expect(400)).body.code).toBe('VALIDATION_FAILED');
  });
});

describe('GST switched off (default)', () => {
  it('bills are plain qty × rate with no tax, and /auth/me says so', async () => {
    const { s, product, box, pcs, cust } = await setup({ gst: false });
    expect((await s.api.get('/auth/me')).body.features).toEqual({ gst: false });
    const inv = (await bill(s, cust.id, [{ productId: product.id, unitId: box, quantity: '2' }, { productId: product.id, unitId: pcs, quantity: '3', discountPercent: '10' }]).expect(201)).body;
    // 2 × 500 = 1000; 3 × 12 = 36 − 10% = 32.40 → 1032.40, rounded to the rupee
    expect(inv).toMatchObject({ taxableTotal: '1032.4000', cgstTotal: '0.0000', sgstTotal: '0.0000', igstTotal: '0.0000', grandTotal: '1032.0000', roundOff: '-0.4000' });
    expect(inv.items.every((i: { taxRate: string; cgst: string }) => i.taxRate === '0.0000' && i.cgst === '0.0000')).toBe(true);
    const tb = (await s.api.get('/accounting/trial-balance')).body.accounts;
    for (const code of ['2110', '2111', '2112']) expect(tb.find((a: { code: string }) => a.code === code).credit).toBe('0.0000');
    expect((await s.api.get('/accounting/trial-balance')).body.balanced).toBe(true);
  });

  it('products can be created without a tax rate while GST is off', async () => {
    const s = await registerTenant(app);
    const units = (await s.api.get('/units')).body as { id: string; code: string }[];
    const p = (await s.api.post('/products', { sku: 'NO-TAX-1', name: 'Plain Item', baseUnitId: units[0].id, baseSellingPrice: '10' }).expect(201)).body;
    expect(p.taxRate).toBe('0.0000');
  });

  it('can be switched on later; old bills keep their tax, new bills get GST; only settings.manage may switch', async () => {
    const { s, product, pcs, cust } = await setup({ gst: false });
    const before = (await bill(s, cust.id, [{ productId: product.id, unitId: pcs, quantity: '10' }]).expect(201)).body;
    expect(before.grandTotal).toBe('120.0000');
    await enableGst(s);
    expect((await s.api.get('/auth/me')).body.features.gst).toBe(true);
    const after = (await bill(s, cust.id, [{ productId: product.id, unitId: pcs, quantity: '10' }]).expect(201)).body;
    expect(after).toMatchObject({ cgstTotal: '10.8000', grandTotal: '142.0000' });
    expect((await invoice(s, before.id)).grandTotal).toBe('120.0000'); // untouched
    const sales = await addUser(app, s, 'SALES');
    await sales.api.put('/settings/gst', { enabled: false }).expect(403);
  });
});
