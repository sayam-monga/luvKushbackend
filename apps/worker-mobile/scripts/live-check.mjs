// Integration check against the LIVE API (default http://localhost:4000).
//   node scripts/live-check.mjs
// Logs in as the demo owner and demo worker, connects the worker socket, the owner creates an order,
// asserts the worker receives order.created within 3 s, the worker starts + scans + readies it, and the
// owner receives order.ready. Also asserts the worker never sees prices.
import { io } from 'socket.io-client';

const ORIGIN = process.env.API_ORIGIN ?? 'http://localhost:4000';
const API = `${ORIGIN}/api/v1`;
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); if (!cond) failures++; };

async function call(token, method, path, body, headers = {}) {
  const res = await fetch(`${API}${path}`, {
    method, headers: { 'content-type': 'application/json', 'x-client-platform': 'worker-android', ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const login = async (email, password) => {
  const r = await call(null, 'POST', '/auth/login', { email, password });
  if (r.body?.status !== 'authenticated') throw new Error(`login ${email} failed: ${JSON.stringify(r.body)}`);
  return r.body;
};
const connect = (token) => new Promise((resolve, reject) => {
  const s = io(ORIGIN, { transports: ['websocket'], auth: { token } });
  s.on('connect', () => resolve(s));
  s.on('connect_error', reject);
  setTimeout(() => reject(new Error('socket connect timeout')), 5000);
});
const waitEvent = (socket, name, pred, ms) => new Promise((resolve) => {
  const t = setTimeout(() => resolve(null), ms);
  socket.on(name, (p) => { if (pred(p)) { clearTimeout(t); resolve(p); } });
});
const hasPrice = (o) => JSON.stringify(o).match(/"(unitPrice|sellingPrice|lineTotal|subtotal|discountPercent)":"[0-9]/);

const owner = await login('demo-owner@wholesaleos.local', 'demo-password-123');
let worker;
try { worker = await login('demo-worker@wholesaleos.local', 'demo-worker-123'); } catch {
  await call(owner.accessToken, 'POST', '/users', { name: 'Demo Worker', email: 'demo-worker@wholesaleos.local', password: 'demo-worker-123', role: 'WAREHOUSE_WORKER' });
  worker = await login('demo-worker@wholesaleos.local', 'demo-worker-123');
}
ok(worker.role === 'WAREHOUSE_WORKER', `worker role is ${worker.role}`);

const O = owner.accessToken, W = worker.accessToken;
const products = (await call(O, 'GET', '/products?pageSize=10')).body.items;
const customers = (await call(O, 'GET', '/customers?pageSize=5')).body.items;
const [p1, p2] = products;
const base1 = p1.units.find((u) => u.isBase);
// Stock for the test: book 10 base units via the owner (idempotency key as the app does)
const add = await call(O, 'POST', '/inventory/adjustments', { productId: p1.id, unitId: base1.unitId, operation: 'STOCK_ADD', quantity: '10' }, { 'idempotency-key': crypto.randomUUID() });
ok(add.status < 300, `owner stock add (${add.status})`);

const ws = await connect(W), os = await connect(O);
ok(ws.connected && os.connected, 'worker and owner sockets connected');

const created = waitEvent(ws, 'order.created', () => true, 3000);
const t0 = Date.now();
const order = (await call(O, 'POST', '/orders', {
  customerId: customers[0].id, isUrgent: true, notes: 'live-check order',
  items: [{ productId: p1.id, unitId: base1.unitId, quantity: '2' }],
}, { 'idempotency-key': crypto.randomUUID() })).body;
ok(!!order?.id, `owner created order ${order?.number}`);
const ev = await created;
ok(!!ev && ev.orderId === order.id, `worker got order.created in ${Date.now() - t0} ms (limit 3000)`);
ok(ev?.isUrgent === true && ev?.itemCount === 1 && !!ev?.customerName, 'event carries urgent flag, item count and customer name');

const queue = await call(W, 'GET', '/orders?statuses=PENDING,PICKING&pageSize=100');
ok(queue.body.items.some((o) => o.id === order.id), 'order is in the worker queue');
ok(!hasPrice(queue.body), 'queue response has no prices');
const view = await call(W, 'GET', `/orders/${order.id}`);
ok(!hasPrice(view.body) && view.body.items.every((i) => i.unitPrice === null && i.lineTotal === null) && view.body.subtotal === null, 'worker order view has no prices');
const prod = await call(W, 'GET', `/products/by-code/${encodeURIComponent(p1.barcodes[0] ?? p1.sku)}`);
ok(prod.status === 200 && !hasPrice(prod.body), 'worker product lookup by code works and has no prices');

// Scan before starting must be rejected, then start
const early = await call(W, 'POST', `/orders/${order.id}/scan`, { code: p1.sku });
ok(early.status === 422 && early.body.code === 'ORDER_NOT_BEING_PACKED', `scan before start rejected (${early.body.code})`);
const started = await call(W, 'POST', `/orders/${order.id}/start`, { takeover: false });
ok(started.status < 300 && started.body.status === 'PICKING', 'worker started packing');

const unknown = await call(W, 'POST', `/orders/${order.id}/scan`, { code: 'NO-SUCH-CODE-XYZ' });
ok(unknown.body.code === 'UNKNOWN_CODE', `unknown code -> ${unknown.body.code}`);
if (p2) {
  const wrong = await call(W, 'POST', `/orders/${order.id}/scan`, { code: p2.barcodes[0] ?? p2.sku });
  ok(wrong.body.code === 'WRONG_ITEM', `wrong item -> ${wrong.body.code}`);
}
const early2 = await call(W, 'POST', `/orders/${order.id}/ready`);
ok(early2.body.code === 'INCOMPLETE_ORDER' && Array.isArray(early2.body.open) && early2.body.open.length === 1, 'ready too early -> INCOMPLETE_ORDER with open[]');

const readyEv = waitEvent(os, 'order.ready', (p) => p.orderId === order.id, 3000);
const code = p1.barcodes[0] ?? p1.sku;
const s1 = await call(W, 'POST', `/orders/${order.id}/scan`, { code, quantity: '1' });
const s2 = await call(W, 'POST', `/orders/${order.id}/scan`, { code, quantity: '1' });
ok(s1.status < 300 && s2.status < 300 && s2.body.order.itemsPicked === 1, 'two scans packed the 2-unit line');
ok(!hasPrice(s2.body), 'scan response has no prices');
const over = await call(W, 'POST', `/orders/${order.id}/scan`, { code });
ok(over.body.code === 'ALREADY_COMPLETE', `extra scan -> ${over.body.code}`);
const ready = await call(W, 'POST', `/orders/${order.id}/ready`);
ok(ready.status < 300 && ready.body.status === 'READY', 'worker marked order ready');
ok(!!(await readyEv), 'owner received order.ready');

const mine = await call(W, 'GET', '/orders?mine=true&statuses=READY,INVOICED&pageSize=50');
ok(mine.body.items.some((o) => o.id === order.id), 'order appears in worker history');

// Cancelled-order behaviour: a second order, cancelled by the owner while the worker is packing it
const o2 = (await call(O, 'POST', '/orders', { customerId: customers[0].id, items: [{ productId: p1.id, unitId: base1.unitId, quantity: '1' }] })).body;
await call(W, 'POST', `/orders/${o2.id}/start`, { takeover: false });
const cancelEv = waitEvent(ws, 'order.cancelled', (p) => p.orderId === o2.id, 3000);
await call(O, 'POST', `/orders/${o2.id}/cancel`, { reason: 'live-check cancel' });
ok(!!(await cancelEv), 'worker got order.cancelled');
const afterCancel = await call(W, 'POST', `/orders/${o2.id}/scan`, { code });
ok(afterCancel.status === 422 && /cancel/i.test(afterCancel.body.message), `scan on cancelled order -> 422 "${afterCancel.body.message}"`);

ws.disconnect(); os.disconnect();
console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
