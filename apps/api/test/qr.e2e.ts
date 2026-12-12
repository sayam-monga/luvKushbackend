import { stickerSerial } from '@wholesaleos/contracts';
import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { addUser, createApp, createHandle, registerTenant, Session } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';

let app: INestApplication;
beforeAll(async () => { app = await createApp(); });
afterAll(async () => { await app.close(); });

type Handle = Awaited<ReturnType<typeof createHandle>>;
const stock = async (s: Session, h: Handle) => (await s.api.get(`/inventory/stock?search=${h.product.sku}`)).body.items[0];

async function setup() {
  const owner = await registerTenant(app, 'owner-android');
  const worker = await addUser(app, owner, 'WAREHOUSE_WORKER', 'worker-android');
  const h = await createHandle(owner); // PCS base, BOX = 50
  const other = await createHandle(owner);
  const cust = (await owner.api.post('/customers', { name: 'Sharma Hardware' }).expect(201)).body;
  const batch = (await owner.api.post('/qr/batches', { count: 12 }).expect(201)).body;
  const codes: string[] = batch.codes;
  const bind = (s: Session, code: string, handle: Handle, quantity: string, mode = 'RECEIVE') =>
    s.api.post(`/qr/${code}/bind`, { productId: handle.product.id, quantity, mode });
  const order = (items: object[]) => owner.api.post('/orders', { customerId: cust.id, items });
  const pack = async (items: object[]) => {
    const o = (await order(items).expect(201)).body;
    await worker.api.post(`/orders/${o.id}/start`, {}).expect(200);
    return o;
  };
  const scan = (orderId: string, code: string, quantity?: string) => worker.api.post(`/orders/${orderId}/scan`, { code, quantity });
  return { owner, worker, h, other, cust, batch: batch.batch, codes, bind, order, pack, scan };
}

describe('Blank sticker batches', () => {
  it('registers codes with sequential serials and random tokens that never repeat, owner only', async () => {
    const { owner, worker, batch, codes } = await setup();
    expect(codes).toHaveLength(12);
    for (const c of codes) expect(c).toMatch(/^WQ-\d{6}-[0-9A-HJKMNP-TV-Z]{6}$/);
    expect(new Set(codes.map((c) => c.slice(-6))).size).toBe(12);
    const n = stickerSerial(codes[0]);
    expect(codes.map(stickerSerial)).toEqual(Array.from({ length: 12 }, (_, i) => n + i));
    const second = (await owner.api.post('/qr/batches', { count: 3 }).expect(201)).body;
    expect(stickerSerial(second.codes[0])).toBe(n + 12);
    expect((await owner.api.get('/qr/batches').expect(200)).body.map((b: { number: number }) => b.number)).toEqual([2, 1]);
    const sheet = (await owner.api.get(`/qr/batches/${batch.id}/codes`).expect(200)).body;
    expect(sheet.codes.map((c: { code: string }) => c.code)).toEqual(codes);
    await worker.api.post('/qr/batches', { count: 5 }).expect(403);
    await owner.api.post('/qr/batches', { count: 0 }).expect(400);
    await owner.api.post('/qr/batches', { count: 5000 }).expect(400);
    expect((await owner.api.get(`/qr/${codes[0]}`).expect(200)).body).toMatchObject({ status: 'BLANK', remainingQty: '0.0000' });
  });

  it('refuses a guessed code: right serial, wrong token', async () => {
    const { owner, codes } = await setup();
    const guessed = codes[0].slice(0, -6) + (codes[0].endsWith('AAAAAA') ? 'BBBBBB' : 'AAAAAA');
    expect((await owner.api.get(`/qr/${guessed}`).expect(404)).body.code).toBe('UNKNOWN_QR');
    expect((await owner.api.get(`/qr/${codes[0].slice(0, 9)}`).expect(404)).body.code).toBe('UNKNOWN_QR');
  });

  it('accepts a scanned code wrapped in a URL or in lower case', async () => {
    const { owner, codes } = await setup();
    const wrapped = encodeURIComponent(`https://example.test/s/${codes[1].toLowerCase()}`);
    expect((await owner.api.get(`/qr/${wrapped}`).expect(200)).body.code).toBe(codes[1]);
  });
});

describe('Receiving stock by sticker', () => {
  it('binds a box of 50 and a part box of 25; stock rises by exactly what was entered', async () => {
    const { worker, owner, h, codes, bind } = await setup();
    const full = (await bind(worker, codes[0], h, '50').expect(200)).body;
    expect(full).toMatchObject({ status: 'ACTIVE', productId: h.product.id, initialQty: '50.0000', remainingQty: '50.0000', usualBoxQty: '50.0000', baseUnit: 'PCS' });
    await bind(worker, codes[1], h, '25').expect(200);
    expect((await stock(owner, h)).physicalQty).toBe('75.0000');
    expect((await owner.api.get('/inventory/movements?productId=' + h.product.id).expect(200)).body.items.map((m: { quantity: string }) => m.quantity).sort()).toEqual(['25.0000', '50.0000']);
  });

  it('rejects reusing a sticker, unknown stickers and bad quantities; retries do not double count', async () => {
    const { worker, owner, h, codes, bind } = await setup();
    await bind(worker, codes[0], h, '50').expect(200);
    const again = await bind(worker, codes[0], h, '50').expect(422);
    expect(again.body.code).toBe('QR_ALREADY_USED');
    await bind(worker, 'WQ-999999', h, '50').expect(404);
    await bind(worker, codes[2], h, '0').expect(400);
    const key = randomUUID();
    const body = { productId: h.product.id, quantity: '40', mode: 'RECEIVE' };
    const rs = await Promise.all([1, 2, 3].map(() => worker.api.post(`/qr/${codes[3]}/bind`, body).set('idempotency-key', key)));
    expect(rs.every((r) => r.status === 200)).toBe(true);
    expect((await stock(owner, h)).physicalQty).toBe('90.0000'); // 50 + 40 once
  });

  it('other businesses cannot see or bind your stickers', async () => {
    const { codes, h } = await setup();
    const stranger = await registerTenant(app);
    await stranger.api.get(`/qr/${codes[0]}`).expect(404);
    const sh = await createHandle(stranger);
    await stranger.api.post(`/qr/${codes[0]}/bind`, { productId: sh.product.id, quantity: '5' }).expect(404);
    expect(h).toBeDefined();
  });
});

describe('Packing from boxes', () => {
  it('order of 15 from a box of 50: shows 50, takes 15, the box stays active with 35', async () => {
    const { worker, owner, h, codes, bind, pack, scan } = await setup();
    await bind(worker, codes[0], h, '50').expect(200);
    const o = await pack([{ productId: h.product.id, unitId: h.pcs, quantity: '15' }]);
    const look = (await worker.api.get(`/qr/${codes[0]}?orderId=${o.id}`).expect(200)).body;
    expect(look).toMatchObject({ remainingQty: '50.0000', forOrder: { needed: '15.0000', suggested: '15.0000' } });
    const r = (await scan(o.id, codes[0]).expect(200)).body; // no quantity: takes what is needed
    expect(r.sticker).toMatchObject({ taken: '15.0000', remainingInBox: '35.0000' });
    expect(r.order.items[0]).toMatchObject({ pickedBase: '15.0000', pickedQuantity: '15.0000', picks: [{ code: codes[0], quantity: '15.0000' }] });
    expect((await owner.api.get(`/qr/${codes[0]}`)).body).toMatchObject({ status: 'ACTIVE', remainingQty: '35.0000' });

    await worker.api.post(`/orders/${o.id}/ready`).expect(200);
    await owner.api.post(`/orders/${o.id}/invoice`, { post: true }).expect(200);
    expect((await stock(owner, h)).physicalQty).toBe('35.0000');
    // a later order sees what is left in the same box
    const o2 = await pack([{ productId: h.product.id, unitId: h.pcs, quantity: '10' }]);
    expect((await worker.api.get(`/qr/${codes[0]}?orderId=${o2.id}`)).body).toMatchObject({ remainingQty: '35.0000', forOrder: { suggested: '10.0000' } });
  });

  it('an explicit smaller quantity can be taken; taking too much or from the wrong item is refused', async () => {
    const { worker, h, other, codes, bind, pack, scan } = await setup();
    await bind(worker, codes[0], h, '50').expect(200);
    await bind(worker, codes[1], other, '50').expect(200);
    const o = await pack([{ productId: h.product.id, unitId: h.pcs, quantity: '20' }]);
    expect((await scan(o.id, codes[1]).expect(422)).body.code).toBe('WRONG_ITEM');
    expect((await scan(o.id, codes[0], '21').expect(422)).body.code).toBe('OVER_PICK');
    expect((await scan(o.id, codes[0], '8').expect(200)).body.sticker.remainingInBox).toBe('42.0000');
    expect((await scan(o.id, codes[0], '12').expect(200)).body.sticker.remainingInBox).toBe('30.0000');
    expect((await scan(o.id, codes[0], '1').expect(422)).body.code).toBe('ALREADY_COMPLETE');
    // the same box twice is one entry, summing to 20
    const view = (await worker.api.get(`/orders/${o.id}`)).body;
    expect(view.items[0].picks).toEqual([expect.objectContaining({ code: codes[0], quantity: '20.0000' })]);
  });

  it('a short box takes what it has and the line needs another box; empty and blank stickers are refused', async () => {
    const { worker, h, codes, bind, pack, scan } = await setup();
    await bind(worker, codes[0], h, '25').expect(200);
    await bind(worker, codes[1], h, '50').expect(200);
    const o = await pack([{ productId: h.product.id, unitId: h.pcs, quantity: '60' }]);
    expect((await scan(o.id, codes[0], '30').expect(422)).body).toMatchObject({ code: 'STICKER_SHORT', remaining: '25.0000' });
    const first = (await scan(o.id, codes[0]).expect(200)).body; // takes all 25
    expect(first.sticker).toMatchObject({ taken: '25.0000', remainingInBox: '0.0000' });
    expect(first.order.itemsPicked).toBe(0);
    expect((await scan(o.id, codes[0]).expect(422)).body.code).toBe('QR_EMPTY');
    expect((await scan(o.id, codes[2]).expect(422)).body.code).toBe('QR_NOT_BOUND');
    await scan(o.id, codes[1]).expect(200); // takes the 35 still needed
    const done = (await worker.api.get(`/orders/${o.id}`)).body;
    expect(done.items[0]).toMatchObject({ pickedBase: '60.0000' });
    await worker.api.post(`/orders/${o.id}/ready`).expect(200);
  });

  it('undoing a scan or cancelling the order puts the quantity back on the box', async () => {
    const { owner, worker, h, codes, bind, pack, scan } = await setup();
    await bind(worker, codes[0], h, '50').expect(200);
    const o = await pack([{ productId: h.product.id, unitId: h.pcs, quantity: '30' }]);
    const r = (await scan(o.id, codes[0], '30').expect(200)).body;
    expect((await owner.api.get(`/qr/${codes[0]}`)).body.remainingQty).toBe('20.0000');
    const undone = (await worker.api.post(`/orders/${o.id}/picks/${r.order.items[0].picks[0].id}/undo`).expect(200)).body;
    expect(undone.items[0]).toMatchObject({ pickedBase: '0.0000', picks: [] });
    expect((await owner.api.get(`/qr/${codes[0]}`)).body).toMatchObject({ remainingQty: '50.0000', status: 'ACTIVE' });
    await scan(o.id, codes[0], '50').expect(422); // only 30 needed
    await scan(o.id, codes[0], '30').expect(200);
    await owner.api.post(`/orders/${o.id}/cancel`, { reason: 'changed mind' }).expect(200);
    expect((await owner.api.get(`/qr/${codes[0]}`)).body).toMatchObject({ remainingQty: '50.0000', status: 'ACTIVE' });
  });

  it('two orders cannot both take the same stock from one box', async () => {
    const { worker, owner, h, codes, bind, cust } = await setup();
    await bind(worker, codes[0], h, '50').expect(200);
    const mk = async () => {
      const o = (await owner.api.post('/orders', { customerId: cust.id, items: [{ productId: h.product.id, unitId: h.pcs, quantity: '40' }] }).expect(201)).body;
      await worker.api.post(`/orders/${o.id}/start`, {}).expect(200);
      return o;
    };
    // stock is only 50, so reserve the second order against extra loose stock to isolate the box race
    await owner.api.post('/inventory/adjustments', { productId: h.product.id, unitId: h.pcs, operation: 'STOCK_ADD', quantity: '100' }).expect(201);
    const [a, b] = [await mk(), await mk()];
    const rs = await Promise.all([a, b].map((o) => worker.api.post(`/orders/${o.id}/scan`, { code: codes[0], quantity: '40' })));
    expect(rs.map((r) => r.status).sort()).toEqual([200, 422]);
    expect(rs.find((r) => r.status === 422)!.body.code).toBe('STICKER_SHORT');
    expect((await owner.api.get(`/qr/${codes[0]}`)).body.remainingQty).toBe('10.0000');
  });
});

describe('Billing partial boxes', () => {
  it('whole boxes bill in the ordered unit; a part box bills per piece at the same rate', async () => {
    const { owner, worker, h, codes, bind, pack, scan } = await setup();
    await bind(worker, codes[0], h, '50').expect(200);
    await bind(worker, codes[1], h, '50').expect(200);
    // 2 boxes ordered at 500 each; the second box only has 30 taken
    const o = await pack([{ productId: h.product.id, unitId: h.box, quantity: '2' }]);
    await scan(o.id, codes[0]).expect(200); // 50
    await scan(o.id, codes[1], '30').expect(200);
    await worker.api.post(`/orders/${o.id}/items/${(await worker.api.get(`/orders/${o.id}`)).body.items[0].id}/short`, { reason: 'Only 80 packed' }).expect(200);
    await worker.api.post(`/orders/${o.id}/ready`).expect(200);
    const inv = (await owner.api.post(`/orders/${o.id}/invoice`, { post: true }).expect(200)).body;
    expect(inv.items).toHaveLength(1);
    expect(inv.items[0]).toMatchObject({ quantity: '80.0000', unitPrice: '10.0000' });
    expect(inv.grandTotal).toBe('800.0000');
    expect((await stock(owner, h)).physicalQty).toBe('20.0000');
    expect((await owner.api.get(`/qr/${codes[1]}`)).body.remainingQty).toBe('20.0000');
  });
});

describe('Labelling existing stock', () => {
  it('tags boxes without changing stock, up to what is unlabelled; reconciliation shows the gap', async () => {
    const { owner, worker, h, codes, bind, pack, scan } = await setup();
    await owner.api.post('/inventory/adjustments', { productId: h.product.id, unitId: h.pcs, operation: 'OPENING', quantity: '120' }).expect(201);
    await bind(worker, codes[0], h, '50', 'TAG_EXISTING').expect(403); // workers cannot tag
    await bind(owner, codes[0], h, '50', 'TAG_EXISTING').expect(200);
    await bind(owner, codes[1], h, '50', 'TAG_EXISTING').expect(200);
    expect((await stock(owner, h)).physicalQty).toBe('120.0000'); // unchanged
    const over = await bind(owner, codes[2], h, '50', 'TAG_EXISTING').expect(422);
    expect(over.body).toMatchObject({ code: 'TAG_EXCEEDS_STOCK', unstickered: '20.0000' });
    await bind(owner, codes[2], h, '20', 'TAG_EXISTING').expect(200);
    const rec = (await owner.api.get(`/qr/reconciliation?search=${h.product.sku}`).expect(200)).body;
    expect(rec).toEqual([expect.objectContaining({ physical: '120.0000', stickered: '120.0000', inOpenOrders: '0.0000', unstickered: '0.0000' })]);
    // everything is labelled, so packing loose by product code is refused
    const o = await pack([{ productId: h.product.id, unitId: h.pcs, quantity: '5' }]);
    expect((await scan(o.id, h.product.barcodes[0]).expect(422)).body.code).toBe('NEEDS_STICKER');
    expect((await scan(o.id, codes[2], '5').expect(200)).body.sticker.remainingInBox).toBe('15.0000');
    const rec2 = (await owner.api.get(`/qr/reconciliation?search=${h.product.sku}`)).body[0];
    expect(rec2).toMatchObject({ physical: '120.0000', stickered: '115.0000', inOpenOrders: '5.0000', unstickered: '0.0000' });
  });

  it('while stock is unlabelled it can still be packed by count, but only up to that amount', async () => {
    const { owner, h, cust } = await setup();
    await owner.api.post('/inventory/adjustments', { productId: h.product.id, unitId: h.pcs, operation: 'OPENING', quantity: '10' }).expect(201);
    const packAs = async (qty: string) => {
      const o = (await owner.api.post('/orders', { customerId: cust.id, items: [{ productId: h.product.id, unitId: h.pcs, quantity: qty }] })).body;
      return o;
    };
    const o1 = await packAs('8');
    await owner.api.post(`/orders/${o1.id}/start`, {}).expect(200);
    await owner.api.post(`/orders/${o1.id}/scan`, { code: h.product.barcodes[0], quantity: '8' }).expect(200);
    // stock 10, 8 already packed loose: a second order for 2 can still be packed, but a third unit cannot
    const o2 = await packAs('2');
    await owner.api.post(`/orders/${o2.id}/start`, {}).expect(200);
    await owner.api.post(`/orders/${o2.id}/scan`, { code: h.product.barcodes[0], quantity: '2' }).expect(200);
    await owner.api.post('/inventory/adjustments', { productId: h.product.id, unitId: h.pcs, operation: 'STOCK_ADD', quantity: '5' }).expect(201);
    const o3 = await packAs('5');
    await owner.api.post(`/orders/${o3.id}/start`, {}).expect(200);
    // the 5 added later are loose too (no sticker was scanned), so they can be packed by count
    await owner.api.post(`/orders/${o3.id}/scan`, { code: h.product.barcodes[0], quantity: '5' }).expect(200);
    const o4 = (await owner.api.post('/orders', { customerId: cust.id, items: [{ productId: h.product.id, unitId: h.pcs, quantity: '1' }] }));
    expect(o4.status).toBe(422); // nothing left to reserve at all
  });
});

describe('Lost or damaged stickers', () => {
  it('void and replace moves the remaining quantity; the old sticker stops working', async () => {
    const { owner, worker, h, codes, bind, pack, scan } = await setup();
    await bind(worker, codes[0], h, '50').expect(200);
    const o = await pack([{ productId: h.product.id, unitId: h.pcs, quantity: '15' }]);
    await scan(o.id, codes[0]).expect(200);
    const v = (await worker.api.post(`/qr/${codes[0]}/void`, { reason: 'torn', replaceWithCode: codes[5] }).expect(200)).body;
    expect(v).toMatchObject({ status: 'VOID', replacedBy: codes[5] });
    expect((await owner.api.get(`/qr/${codes[5]}`)).body).toMatchObject({ status: 'ACTIVE', remainingQty: '35.0000', productId: h.product.id });
    expect((await scan(o.id, codes[0]).expect(422)).body.code).toBe('QR_VOID');
    // the 15 already counted on the order now belong to the new sticker, so undo restores it there
    const pickId = (await worker.api.get(`/orders/${o.id}`)).body.items[0].picks[0];
    expect(pickId.code).toBe(codes[5]);
    await worker.api.post(`/orders/${o.id}/picks/${pickId.id}/undo`).expect(200);
    expect((await owner.api.get(`/qr/${codes[5]}`)).body.remainingQty).toBe('50.0000');
    await worker.api.post(`/qr/${codes[1]}/void`, { reason: 'unused sticker', replaceWithCode: codes[6] }).expect(422); // blank: nothing to replace
    await worker.api.post(`/qr/${codes[5]}/void`, { reason: 'lost' }).expect(403); // void without replacing needs manager rights
    await owner.api.post(`/qr/${codes[5]}/void`, { reason: 'lost' }).expect(200);
  });

  it('correcting a box after a recount adjusts stock by the difference', async () => {
    const { owner, worker, h, codes, bind } = await setup();
    await bind(worker, codes[0], h, '50').expect(200);
    await worker.api.post(`/qr/${codes[0]}/adjust`, { quantity: '45', reason: 'recount' }).expect(403);
    const v = (await owner.api.post(`/qr/${codes[0]}/adjust`, { quantity: '45', reason: 'recount: 5 missing' }).expect(200)).body;
    expect(v.remainingQty).toBe('45.0000');
    expect((await stock(owner, h)).physicalQty).toBe('45.0000');
    expect((await owner.api.post(`/qr/${codes[0]}/adjust`, { quantity: '0', reason: 'empty' }).expect(200)).body.status).toBe('EMPTY');
    expect((await stock(owner, h)).physicalQty).toBe('0.0000');
  });
});

describe('Strict mode (every item needs a box sticker)', () => {
  it('refuses loose scans and typed counts, but sticker scans work', async () => {
    const { owner, worker, h, codes, bind, pack, scan } = await setup();
    await owner.api.post('/inventory/adjustments', { productId: h.product.id, unitId: h.pcs, operation: 'OPENING', quantity: '100' }).expect(201);
    await bind(owner, codes[0], h, '50', 'TAG_EXISTING').expect(200);
    const prev = process.env.ALLOW_LOOSE_PICKS;
    process.env.ALLOW_LOOSE_PICKS = 'false';
    try {
      const o = await pack([{ productId: h.product.id, unitId: h.pcs, quantity: '10' }]);
      expect((await scan(o.id, h.product.barcodes[0]).expect(422)).body.code).toBe('NEEDS_STICKER');
      const itemId = (await worker.api.get(`/orders/${o.id}`)).body.items[0].id;
      expect((await worker.api.post(`/orders/${o.id}/items/${itemId}/picked`, { quantity: '5' }).expect(422)).body.code).toBe('NEEDS_STICKER');
      await scan(o.id, codes[0]).expect(200);
      await worker.api.post(`/orders/${o.id}/ready`).expect(200);

      // Simulate a loose pick left by a pre-sticker client; the server must not mark it ready.
      const legacy = await pack([{ productId: h.product.id, unitId: h.pcs, quantity: '5' }]);
      const legacyItem = (await worker.api.get(`/orders/${legacy.id}`)).body.items[0];
      const db = app.get(PrismaService);
      await db.orderItemPick.create({ data: { tenantId: owner.tenantId, orderItemId: legacyItem.id, quantity: '5', createdBy: worker.userId } });
      await db.orderItem.update({ where: { id: legacyItem.id }, data: { pickedBase: '5', pickedQuantity: '5' } });
      expect((await worker.api.post(`/orders/${legacy.id}/ready`).expect(422)).body.code).toBe('NEEDS_STICKER');
    } finally { process.env.ALLOW_LOOSE_PICKS = prev; }
  });
});
