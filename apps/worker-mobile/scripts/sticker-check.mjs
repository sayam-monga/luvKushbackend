// Box-sticker flow against the LIVE API (default http://localhost:4000).  node scripts/sticker-check.mjs
// Owner registers a batch, worker receives two boxes (50 and a 25 part box), owner orders 15, worker scans:
// asserts 35 left in the box, the line is done in base units, order ready, and no prices reach the worker.
const ORIGIN = process.env.API_ORIGIN ?? 'http://localhost:4000';
const API = `${ORIGIN}/api/v1`;
let failures = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) failures++; };
const call = async (token, method, path, body, headers = {}) => {
  const res = await fetch(`${API}${path}`, { method, headers: { 'content-type': 'application/json', 'x-client-platform': 'worker-android', ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const t = await res.text(); return { status: res.status, body: t ? JSON.parse(t) : null };
};
const login = async (email, password) => { const r = await call(null, 'POST', '/auth/login', { email, password }); if (r.body?.status !== 'authenticated') throw new Error(`login ${email}: ${JSON.stringify(r.body)}`); return r.body.accessToken; };
const hasPrice = (o) => /"(unitPrice|sellingPrice|lineTotal|subtotal|discountPercent)":"[0-9]/.test(JSON.stringify(o));

const O = await login('demo-owner@wholesaleos.local', 'demo-password-123');
const W = await login('demo-worker@wholesaleos.local', 'demo-worker-123');
const [product] = (await call(O, 'GET', '/products?pageSize=1')).body.items;
const customer = (await call(O, 'GET', '/customers?pageSize=1')).body.items[0];
const base = product.units.find((u) => u.isBase);

// Usual box = largest unit conversion (what the app prefills)
const wp = (await call(W, 'GET', `/products/${product.id}`)).body;
const usual = Math.max(...wp.units.map((u) => Number(u.conversionFactor)));
ok(wp.units.length > 0 && Number.isFinite(usual), `worker reads product units, usual box = ${usual}`);

const batch = await call(O, 'POST', '/qr/batches', { count: 4 });
ok(batch.status < 300 && batch.body.codes.length === 4, `owner registered a batch (${batch.body?.codes?.[0]} .. ${batch.body?.codes?.[3]})`);
const [c1, c2, c3, c4] = batch.body.codes;

const lookup = await call(W, 'GET', `/qr/${c1}`);
ok(lookup.body.status === 'BLANK', 'blank sticker looks up as BLANK for the worker');
ok((await call(W, 'GET', '/qr/WQ-NOPE-0')).body.code === 'UNKNOWN_QR', 'unregistered code -> UNKNOWN_QR');
const stock0 = Number((await call(O, 'GET', `/inventory/stock?search=${encodeURIComponent(product.sku)}&pageSize=5`)).body.items.find((r) => r.productId === product.id)?.physicalQty ?? 0);

const bind = (code, qty, key = crypto.randomUUID()) => call(W, 'POST', `/qr/${code}/bind`, { productId: product.id, quantity: String(qty), mode: 'RECEIVE' }, { 'idempotency-key': key });
const key1 = crypto.randomUUID();
const b1 = await bind(c1, 50, key1);
ok(b1.status === 200 && Number(b1.body.remainingQty) === 50, 'worker received box 1 (50)');
const b1retry = await bind(c1, 50, key1);
ok(b1retry.status === 200, 'same Idempotency-Key retried: same result, no second booking');
const b2 = await bind(c2, 25);
ok(b2.status === 200 && Number(b2.body.remainingQty) === 25, 'worker received part box 2 (25)');
const again = await bind(c1, 50);
ok(again.status === 422 && again.body.code === 'QR_ALREADY_USED' && !!again.body.productName, `bound sticker again -> QR_ALREADY_USED (${again.body.productName}, ${again.body.remainingQty} left)`);
ok((await bind('WQ-NOPE-0', 5)).body.code === 'UNKNOWN_QR', 'bind unregistered -> UNKNOWN_QR');
const stock1 = Number((await call(O, 'GET', `/inventory/stock?search=${encodeURIComponent(product.sku)}&pageSize=5`)).body.items.find((r) => r.productId === product.id)?.physicalQty ?? 0);
ok(stock1 - stock0 === 75, `stock rose by exactly 75 (${stock0} -> ${stock1})`);

const order = (await call(O, 'POST', '/orders', { customerId: customer.id, items: [{ productId: product.id, unitId: base.unitId, quantity: '15' }] }, { 'idempotency-key': crypto.randomUUID() })).body;
ok(!!order?.id, `owner created order ${order?.number} for 15 ${base.unitCode}`);
await call(W, 'POST', `/orders/${order.id}/start`, { takeover: false });

const look = (await call(W, 'GET', `/qr/${c1}?orderId=${order.id}`)).body;
ok(Number(look.forOrder?.needed) === 15 && Number(look.forOrder?.suggested) === 15, 'order lookup suggests taking 15');
const blankScan = await call(W, 'POST', `/orders/${order.id}/scan`, { code: c3 });
ok(blankScan.body.code === 'QR_NOT_BOUND', `scan a blank sticker -> ${blankScan.body.code}`);
const tooMany = await call(W, 'POST', `/orders/${order.id}/scan`, { code: c2, quantity: '30' });
ok(tooMany.body.code === 'STICKER_SHORT' && Number(tooMany.body.remaining) === 25, `take 30 from a 25 box -> ${tooMany.body.code} (remaining ${tooMany.body.remaining})`);
const over = await call(W, 'POST', `/orders/${order.id}/scan`, { code: c1, quantity: '16' });
ok(over.body.code === 'OVER_PICK' && Number(over.body.remaining) === 15, `take 16 for a 15 line -> ${over.body.code} (remaining ${over.body.remaining})`);

const scan = await call(W, 'POST', `/orders/${order.id}/scan`, { code: c1, quantity: '15' });
ok(scan.status < 300 && Number(scan.body.sticker.taken) === 15 && Number(scan.body.sticker.remainingInBox) === 35, `scan took 15, ${scan.body.sticker?.remainingInBox} left in the box`);
const line = scan.body.order.items[0];
ok(Number(line.pickedBase) === 15 && Number(line.baseQuantity) === 15 && line.picks.length === 1 && line.picks[0].code === c1, 'line is 15/15 in base units with one pick on the sticker');
ok(!hasPrice(scan.body), 'scan response has no prices');
ok((await call(W, 'POST', `/orders/${order.id}/scan`, { code: c1 })).body.code === 'ALREADY_COMPLETE', 'scan again -> ALREADY_COMPLETE');

const undo = await call(W, 'POST', `/orders/${order.id}/picks/${line.picks[0].id}/undo`);
ok(undo.status < 300 && Number(undo.body.items[0].pickedBase) === 0, 'undo pick puts it back');
ok(Number((await call(W, 'GET', `/qr/${c1}`)).body.remainingQty) === 50, 'box is back to 50 after undo');
const quick = await call(W, 'POST', `/orders/${order.id}/scan`, { code: c1 });
ok(Number(quick.body.sticker?.taken) === 15 && Number(quick.body.sticker?.remainingInBox) === 35, 'quick scan (no quantity) takes what is needed, 35 left');

const ready = await call(W, 'POST', `/orders/${order.id}/ready`);
ok(ready.status < 300 && ready.body.status === 'READY', 'order marked ready');
ok(!hasPrice(ready.body) && !hasPrice((await call(W, 'GET', `/orders/${order.id}`)).body), 'no prices in worker order views');

// Damaged sticker: replace c1 (35 left) with c4
const rep = await call(W, 'POST', `/qr/${c1}/void`, { reason: 'Torn or damaged', replaceWithCode: c4 });
ok(rep.status === 200 && rep.body.status === 'VOID' && rep.body.replacedBy === c4, 'worker replaced a damaged sticker');
const n4 = (await call(W, 'GET', `/qr/${c4}`)).body;
ok(n4.status === 'ACTIVE' && Number(n4.remainingQty) === 35, `new sticker carries the 35 left`);
ok((await call(W, 'POST', `/qr/${c1}/void`, { reason: 'again', replaceWithCode: c3 })).body.code === 'QR_ALREADY_VOID', 'voiding again -> QR_ALREADY_VOID');
ok((await call(W, 'POST', `/qr/${c2}/void`, { reason: 'Torn label', replaceWithCode: c4 })).body.code === 'REPLACEMENT_NOT_BLANK', 'replace with a used sticker -> REPLACEMENT_NOT_BLANK');

console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
