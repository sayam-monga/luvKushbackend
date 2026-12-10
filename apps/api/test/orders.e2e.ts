import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { io as connect, Socket } from 'socket.io-client';
import { PushService } from '../src/notifications/push.service';
import { addUser, apiFor, createApp, createHandle, registerTenant, Session } from './helpers';

let app: INestApplication;
let push: PushService;
beforeAll(async () => { app = await createApp(); push = app.get(PushService); });
afterAll(async () => { await app.close(); });

type Handle = Awaited<ReturnType<typeof createHandle>>;
const stock = async (s: Session, h: Handle) => (await s.api.get(`/inventory/stock?search=${h.product.sku}`)).body.items[0];
const token = () => `ExponentPushToken[${randomUUID()}]`;

async function setup() {
  const owner = await registerTenant(app, 'owner-android');
  const worker = await addUser(app, owner, 'WAREHOUSE_WORKER', 'worker-android');
  const h1 = await createHandle(owner);
  const h2 = await createHandle(owner);
  for (const h of [h1, h2]) await owner.api.post('/inventory/adjustments', { productId: h.product.id, unitId: h.pcs, operation: 'OPENING', quantity: '1000' }).expect(201);
  const cust = (await owner.api.post('/customers', { name: 'Sharma Hardware' }).expect(201)).body;
  const workerPush = token();
  await worker.api.post('/devices', { pushToken: workerPush, platform: 'android' }).expect(204);
  const ownerPush = token();
  await owner.api.post('/devices', { pushToken: ownerPush, platform: 'ios' }).expect(204);
  push.sentInTest.length = 0;
  const order = (items = [{ productId: h1.product.id, unitId: h1.box, quantity: '2' }, { productId: h2.product.id, unitId: h2.pcs, quantity: '10' }], extra: object = {}) =>
    owner.api.post('/orders', { customerId: cust.id, items, ...extra });
  return { owner, worker, h1, h2, cust, workerPush, ownerPush, order };
}
const scan = (s: Session, orderId: string, h: Handle, quantity?: string) => s.api.post(`/orders/${orderId}/scan`, { code: h.product.barcodes[0], quantity });

describe('Order → warehouse → ready → bill', () => {
  it('full flow with alerts, reservations, scanning and billing', async () => {
    const { owner, worker, h1, h2, workerPush, ownerPush, order } = await setup();

    // Owner places the order: stock reserved, worker's phone alerted
    const o = (await order().expect(201)).body;
    expect(o).toMatchObject({ status: 'PENDING', itemsTotal: 2, itemsPicked: 0, subtotal: '1120.0000', isUrgent: false });
    expect(o.number).toMatch(/^ORD\/\d{4}-\d{2}\/00001$/);
    expect(await stock(owner, h1)).toMatchObject({ physicalQty: '1000.0000', reservedQty: '100.0000', availableQty: '900.0000' });
    expect(push.sentInTest).toEqual([expect.objectContaining({ to: workerPush, title: 'New order', channelId: 'new-orders', body: expect.stringContaining('Sharma Hardware · 2 items') })]);
    const inbox = (await worker.api.get('/notifications').expect(200)).body;
    expect(inbox).toMatchObject({ unread: 1, items: [expect.objectContaining({ type: 'order.created' })] });

    // Worker sees the order but never a price
    const wq = (await worker.api.get('/orders?statuses=PENDING,PICKING').expect(200)).body;
    expect(wq.items).toEqual([expect.objectContaining({ id: o.id, customerName: 'Sharma Hardware', subtotal: null })]);
    const wo = (await worker.api.get(`/orders/${o.id}`).expect(200)).body;
    expect(wo.items.every((i: { unitPrice: unknown; lineTotal: unknown }) => i.unitPrice === null && i.lineTotal === null)).toBe(true);
    expect(wo.subtotal).toBeNull();
    expect((await owner.api.get(`/orders/${o.id}`)).body.items[0].unitPrice).toBe('500.0000');

    // Cannot pack before starting; then start
    await scan(worker, o.id, h1).expect(422);
    const started = (await worker.api.post(`/orders/${o.id}/start`, {}).expect(200)).body;
    expect(started).toMatchObject({ status: 'PICKING', picker: { name: 'WAREHOUSE_WORKER user' } });
    await worker.api.post(`/orders/${o.id}/start`, {}).expect(200); // idempotent for the same worker

    // Scanning: wrong item, correct items, over-pick
    const stranger = await createHandle(owner);
    expect((await scan(worker, o.id, stranger).expect(422)).body.code).toBe('WRONG_ITEM');
    await worker.api.post(`/orders/${o.id}/scan`, { code: 'NO-SUCH-CODE' }).expect(404);
    const s1 = (await scan(worker, o.id, h1).expect(200)).body;
    expect(s1.matched.sku).toBe(h1.product.sku);
    expect(s1.order.items[0].pickedQuantity).toBe('1.0000');
    await scan(worker, o.id, h1).expect(200);
    expect((await scan(worker, o.id, h1).expect(422)).body.code).toBe('ALREADY_COMPLETE');
    expect((await scan(worker, o.id, h2, '11').expect(422)).body.code).toBe('OVER_PICK');

    // Not ready until everything is packed or reported short
    const notReady = (await worker.api.post(`/orders/${o.id}/ready`).expect(422)).body;
    expect(notReady).toMatchObject({ code: 'INCOMPLETE_ORDER', open: [expect.objectContaining({ sku: h2.product.sku, needed: '10.0000' })] });
    // Pack 8 of 10 and report the rest short
    const item2 = wo.items[1].id;
    await worker.api.post(`/orders/${o.id}/items/${item2}/picked`, { quantity: '8' }).expect(200);
    await worker.api.post(`/orders/${o.id}/items/${item2}/short`, { reason: 'Only 8 on the shelf' }).expect(200);

    push.sentInTest.length = 0;
    const ready = (await worker.api.post(`/orders/${o.id}/ready`).expect(200)).body;
    expect(ready.status).toBe('READY');
    expect(ready.events.map((e: { type: string }) => e.type)).toEqual(['created', 'picking_started', 'shortage', 'ready']);
    // The owner is told it is ready (not the worker who pressed the button)
    expect(push.sentInTest).toEqual([expect.objectContaining({ to: ownerPush, title: 'Order ready' })]);
    expect((await owner.api.get('/notifications')).body.items[0]).toMatchObject({ type: 'order.ready' });

    // Owner bills what was actually packed, at the agreed prices; reservation becomes a real deduction
    const inv = (await owner.api.post(`/orders/${o.id}/invoice`, { post: true }).expect(200)).body;
    expect(inv).toMatchObject({ status: 'POSTED', orderId: o.id, grandTotal: '1096.0000' }); // 1000 + 8 × 12
    expect(inv.items.map((i: { quantity: string; priceSource: string }) => [i.quantity, i.priceSource])).toEqual([['2.0000', 'ORDER'], ['8.0000', 'ORDER']]);
    expect(await stock(owner, h1)).toMatchObject({ physicalQty: '900.0000', reservedQty: '0.0000' });
    expect(await stock(owner, h2)).toMatchObject({ physicalQty: '992.0000', reservedQty: '0.0000' }); // the 2 short were never sold
    const done = (await owner.api.get(`/orders/${o.id}`)).body;
    expect(done).toMatchObject({ status: 'INVOICED', invoiceId: inv.id });
    await owner.api.post(`/orders/${o.id}/invoice`, { post: true }).expect(422);
    expect((await owner.api.get(`/customers/${o.customerId}/ledger`)).body.closingBalance).toBe('1096.0000');
  });

  it('draft bill from an order: deleting it makes the order billable again', async () => {
    const { owner, worker, h1, order } = await setup();
    const o = (await order([{ productId: h1.product.id, unitId: h1.pcs, quantity: '3' }]).expect(201)).body;
    await worker.api.post(`/orders/${o.id}/start`, {}).expect(200);
    await scan(worker, o.id, h1, '3').expect(200);
    await worker.api.post(`/orders/${o.id}/ready`).expect(200);
    const draft = (await owner.api.post(`/orders/${o.id}/invoice`, { post: false }).expect(200)).body;
    expect(draft.status).toBe('DRAFT');
    expect((await stock(owner, h1)).reservedQty).toBe('3.0000'); // still held until posted
    await owner.api.delete(`/invoices/${draft.id}`).expect(204);
    expect((await owner.api.get(`/orders/${o.id}`)).body).toMatchObject({ status: 'READY', invoiceId: null });
    await owner.api.post(`/orders/${o.id}/invoice`, { post: true }).expect(200);
  });

  it('the owner can pack an order himself', async () => {
    const { owner, h1, order } = await setup();
    const o = (await order([{ productId: h1.product.id, unitId: h1.pcs, quantity: '2' }]).expect(201)).body;
    await owner.api.post(`/orders/${o.id}/start`, {}).expect(200);
    await scan(owner, o.id, h1, '2').expect(200);
    expect((await owner.api.post(`/orders/${o.id}/ready`).expect(200)).body.status).toBe('READY');
  });
});

describe('Stock safety, cancellation and conflicts', () => {
  it('refuses an order the warehouse cannot cover and holds nothing', async () => {
    const { owner, h1, order } = await setup();
    const r = await order([{ productId: h1.product.id, unitId: h1.pcs, quantity: '1001' }]).expect(422);
    expect(r.body).toMatchObject({ code: 'INSUFFICIENT_STOCK', shortages: [expect.objectContaining({ available: '1000.0000' })] });
    expect((await stock(owner, h1)).reservedQty).toBe('0.0000');
    expect((await owner.api.get('/orders')).body.total).toBe(0);
    // A second order cannot take stock the first one reserved
    await order([{ productId: h1.product.id, unitId: h1.pcs, quantity: '600' }]).expect(201);
    await order([{ productId: h1.product.id, unitId: h1.pcs, quantity: '600' }]).expect(422);
  });

  it('cancelling releases the stock and tells the warehouse to stop', async () => {
    const { owner, worker, h1, workerPush, order } = await setup();
    const o = (await order([{ productId: h1.product.id, unitId: h1.pcs, quantity: '50' }]).expect(201)).body;
    await worker.api.post(`/orders/${o.id}/start`, {}).expect(200);
    push.sentInTest.length = 0;
    expect((await owner.api.post(`/orders/${o.id}/cancel`, { reason: 'Customer changed mind' }).expect(200)).body.status).toBe('CANCELLED');
    expect((await stock(owner, h1)).reservedQty).toBe('0.0000');
    expect(push.sentInTest).toEqual([expect.objectContaining({ to: workerPush, title: 'Order cancelled' })]);
    await scan(worker, o.id, h1).expect(422);
    await owner.api.post(`/orders/${o.id}/cancel`, { reason: 'twice' }).expect(422);
    await worker.api.post(`/orders/${o.id}/cancel`, { reason: 'not allowed' }).expect(403);
  });

  it('only one worker packs an order; another can take over; others cannot scan it', async () => {
    const { owner, worker, h1, order } = await setup();
    const worker2 = await addUser(app, owner, 'WAREHOUSE_WORKER', 'worker-android');
    const o = (await order([{ productId: h1.product.id, unitId: h1.pcs, quantity: '5' }]).expect(201)).body;
    const rs = await Promise.all([worker, worker2].map((w) => w.api.post(`/orders/${o.id}/start`, {})));
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409]);
    const loser = rs[0].status === 409 ? worker : worker2, winner = loser === worker ? worker2 : worker;
    expect(rs.find((r) => r.status === 409)!.body.code).toBe('ORDER_BEING_PACKED');
    expect((await scan(loser, o.id, h1).expect(403)).body.code).toBe('NOT_YOUR_ORDER');
    await scan(winner, o.id, h1).expect(200);
    await loser.api.post(`/orders/${o.id}/start`, { takeover: true }).expect(200);
    await scan(winner, o.id, h1).expect(403);
    await scan(loser, o.id, h1).expect(200);
  });

  it('a retried order request creates one order and alerts once', async () => {
    const { owner, h1, cust } = await setup();
    const key = randomUUID();
    const body = { customerId: cust.id, items: [{ productId: h1.product.id, unitId: h1.pcs, quantity: '4' }] };
    const rs = await Promise.all([1, 2, 3].map(() => owner.api.post('/orders', body).set('idempotency-key', key)));
    expect(new Set(rs.map((r) => r.body.id)).size).toBe(1);
    expect((await owner.api.get('/orders')).body.total).toBe(1);
    expect(push.sentInTest.filter((m) => m.title === 'New order')).toHaveLength(1);
    expect((await stock(owner, h1)).reservedQty).toBe('4.0000');
  });

  it('urgent orders alert loudly and sort first in the queue', async () => {
    const { worker, h1, order } = await setup();
    const normal = (await order([{ productId: h1.product.id, unitId: h1.pcs, quantity: '1' }]).expect(201)).body;
    push.sentInTest.length = 0;
    const urgent = (await order([{ productId: h1.product.id, unitId: h1.pcs, quantity: '1' }], { isUrgent: true }).expect(201)).body;
    expect(push.sentInTest[0].title).toBe('URGENT new order');
    const q = (await worker.api.get('/orders?statuses=PENDING,PICKING')).body.items.map((x: { id: string }) => x.id);
    expect(q).toEqual([urgent.id, normal.id]);
  });
});

describe('Worker access, tenants and devices', () => {
  it('workers add stock by scanning but cannot create orders, reduce stock or see prices', async () => {
    const { owner, worker, h1 } = await setup();
    await worker.api.post('/inventory/adjustments', { productId: h1.product.id, unitId: h1.box, operation: 'STOCK_ADD', quantity: '3' }).expect(201);
    expect((await stock(owner, h1)).physicalQty).toBe('1150.0000'); // 3 boxes of 50
    await worker.api.post('/inventory/adjustments', { productId: h1.product.id, unitId: h1.pcs, operation: 'DAMAGE', quantity: '1' }).expect(403);
    await worker.api.post('/orders', { customerId: randomUUID(), items: [{ productId: h1.product.id, unitId: h1.pcs, quantity: '1' }] }).expect(403);
    const p = (await worker.api.get(`/products/by-code/${h1.product.barcodes[0]}`).expect(200)).body;
    expect(p.units.every((u: { sellingPrice: unknown }) => u.sellingPrice === null)).toBe(true);
    expect((await worker.api.get('/products')).body.items[0].units[0].sellingPrice).toBeNull();
    expect((await owner.api.get(`/products/${h1.product.id}`)).body.units[0].sellingPrice).not.toBeNull();
    await worker.api.get('/customers').expect(403);
    await worker.api.get('/invoices').expect(403);
  });

  it('other businesses cannot see or touch the order', async () => {
    const { owner, h1, order } = await setup();
    const o = (await order([{ productId: h1.product.id, unitId: h1.pcs, quantity: '1' }]).expect(201)).body;
    const other = await registerTenant(app);
    const otherWorker = await addUser(app, other, 'WAREHOUSE_WORKER');
    await other.api.get(`/orders/${o.id}`).expect(404);
    await otherWorker.api.get(`/orders/${o.id}`).expect(404);
    await otherWorker.api.post(`/orders/${o.id}/start`, {}).expect(404);
    await other.api.post(`/orders/${o.id}/cancel`, { reason: 'hostile' }).expect(404);
    expect((await otherWorker.api.get('/orders')).body.total).toBe(0);
    expect(owner.tenantId).not.toBe(other.tenantId);
  });

  it('a push token follows the phone: re-registering under another user stops alerts to the old one', async () => {
    const { owner, worker, h1, order } = await setup();
    const worker2 = await addUser(app, owner, 'WAREHOUSE_WORKER');
    const shared = token();
    await worker.api.post('/devices', { pushToken: shared, platform: 'ios' }).expect(204);
    await worker2.api.post('/devices', { pushToken: shared, platform: 'ios' }).expect(204);
    await worker.api.post('/devices', { pushToken: 'not-an-expo-token-123', platform: 'ios' }).expect(400);
    push.sentInTest.length = 0;
    await order([{ productId: h1.product.id, unitId: h1.pcs, quantity: '1' }]).expect(201);
    expect(push.sentInTest.filter((m) => m.to === shared)).toHaveLength(1); // delivered once, to the new holder
    await worker2.api.delete('/devices').send({ pushToken: shared }).expect(204);
    push.sentInTest.length = 0;
    await order([{ productId: h1.product.id, unitId: h1.pcs, quantity: '1' }]).expect(201);
    expect(push.sentInTest.filter((m) => m.to === shared)).toHaveLength(0);
  });
});

describe('Live updates (Socket.IO)', () => {
  let url: string;
  const sockets: Socket[] = [];
  beforeAll(async () => { await app.listen(0); url = `http://localhost:${(app.getHttpServer().address() as { port: number }).port}`; });
  afterEach(() => { while (sockets.length) sockets.pop()!.disconnect(); });
  const open = (t: string) => new Promise<Socket>((resolve) => {
    const s = connect(url, { auth: { token: t }, transports: ['websocket'], reconnection: false });
    // The server accepts the handshake, then validates and may kick; wait long enough to see a kick
    sockets.push(s); s.on('connect', () => setTimeout(() => resolve(s), 400)); s.on('connect_error', () => resolve(s));
  });
  const next = <T>(s: Socket, ev: string) => new Promise<T>((resolve, reject) => { s.once(ev, resolve); setTimeout(() => reject(new Error(`no ${ev}`)), 3000); });

  it('warehouse sockets get new-order events after commit; other tenants and anonymous clients do not', async () => {
    const { owner, worker, h1, order } = await setup();
    const otherTenantWorker = await addUser(app, await registerTenant(app), 'WAREHOUSE_WORKER');
    const ws = await open(worker.token);
    const os = await open(owner.token);
    const foreign = await open(otherTenantWorker.token);
    const anon = await open('garbage');
    expect(ws.connected && os.connected && foreign.connected).toBe(true);
    expect(anon.connected).toBe(false);

    const heard: string[] = [];
    foreign.onAny((e) => heard.push(e));
    const pWorker = next<{ number: string; customerName: string; itemCount: number }>(ws, 'order.created');
    const pAlert = next<{ title: string }>(ws, 'notification.created');
    const o = (await order([{ productId: h1.product.id, unitId: h1.pcs, quantity: '2' }]).expect(201)).body;
    expect(await pWorker).toMatchObject({ number: o.number, customerName: 'Sharma Hardware', itemCount: 1 });
    expect((await pAlert).title).toBe('New order');
    // the order is already readable by the time the event arrives (emitted after commit)
    await worker.api.get(`/orders/${o.id}`).expect(200);

    const pReady = next<{ status: string }>(os, 'order.ready');
    await worker.api.post(`/orders/${o.id}/start`, {}).expect(200);
    await scan(worker, o.id, h1, '2').expect(200);
    await worker.api.post(`/orders/${o.id}/ready`).expect(200);
    expect((await pReady).status).toBe('READY');
    expect(heard).toEqual([]);
  });

  it('a deactivated user cannot connect', async () => {
    const owner = await registerTenant(app);
    const w = await addUser(app, owner, 'WAREHOUSE_WORKER');
    await owner.api.patch(`/users/${w.userId}`, { isActive: false }).expect(200);
    expect((await open(w.token)).connected).toBe(false);
  });
});
