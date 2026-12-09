import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaClient, Prisma } from '@prisma/client';
import { InventoryService } from '../src/inventory/inventory.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { createApp, createHandle, registerTenant, Session } from './helpers';

let app: INestApplication;
beforeAll(async () => { app = await createApp(); });
afterAll(async () => { await app.close(); });

const add = (s: Session, productId: string, unitId: string, operation: string, quantity: string, extra: object = {}) =>
  s.api.post('/inventory/adjustments', { productId, unitId, operation, quantity, ...extra });
const stockOf = async (s: Session, sku: string) => (await s.api.get(`/inventory/stock?search=${sku}`)).body.items[0];

describe('Inventory ledger', () => {
  it('normalises units to base quantity and keeps a running ledger', async () => {
    const s = await registerTenant(app);
    const { product, pcs, box } = await createHandle(s);
    await add(s, product.id, box, 'OPENING', '2').expect(201);           // 100 pcs
    await add(s, product.id, pcs, 'STOCK_ADD', '15').expect(201);        // 115
    const dmg = await add(s, product.id, pcs, 'DAMAGE', '5').expect(201); // 110
    expect(dmg.body).toMatchObject({ quantity: '-5.0000', balanceAfter: '110.0000' });
    await add(s, product.id, pcs, 'ADJUSTMENT', '-10', { reason: 'Count correction' }).expect(201); // 100
    expect(await stockOf(s, product.sku)).toMatchObject({ physicalQty: '100.0000', availableQty: '100.0000', baseUnit: 'PCS', isLowStock: false });
    const mv = await s.api.get(`/inventory/movements?productId=${product.id}`).expect(200);
    expect(mv.body.items.map((m: { type: string }) => m.type)).toEqual(['ADJUSTMENT', 'DAMAGE', 'STOCK_ADD', 'OPENING']);
  });

  it('enforces business rules', async () => {
    const s = await registerTenant(app);
    const { product, pcs } = await createHandle(s);
    expect((await add(s, product.id, pcs, 'DAMAGE', '1').expect(422)).body.code).toBe('INSUFFICIENT_STOCK');
    await add(s, product.id, pcs, 'OPENING', '10').expect(201);
    expect((await add(s, product.id, pcs, 'OPENING', '10').expect(422)).body.code).toBe('OPENING_ALREADY_SET');
    expect((await add(s, product.id, pcs, 'ADJUSTMENT', '-1').expect(400)).body.code).toBe('REASON_REQUIRED');
    expect((await add(s, product.id, pcs, 'DAMAGE', '-1').expect(400)).body.code).toBe('NEGATIVE_QUANTITY');
  });

  it('flags low stock against available quantity', async () => {
    const s = await registerTenant(app);
    const { product, pcs } = await createHandle(s); // threshold 20
    await add(s, product.id, pcs, 'OPENING', '15').expect(201);
    const low = await s.api.get('/inventory/stock?lowStockOnly=true').expect(200);
    expect(low.body.items.map((r: { productId: string }) => r.productId)).toEqual([product.id]);
  });

  it('idempotency key: a retried request applies once', async () => {
    const s = await registerTenant(app);
    const { product, pcs } = await createHandle(s);
    const key = randomUUID();
    const body = { productId: product.id, unitId: pcs, operation: 'STOCK_ADD', quantity: '7' };
    const [r1, r2, r3] = await Promise.all([1, 2, 3].map(() => s.api.post('/inventory/adjustments', body).set('idempotency-key', key)));
    expect([r1.status, r2.status, r3.status]).toEqual([201, 201, 201]);
    expect(new Set([r1.body.id, r2.body.id, r3.body.id]).size).toBe(1);
    expect((await stockOf(s, product.sku)).physicalQty).toBe('7.0000');
    // Same key with a different body is refused
    await s.api.post('/inventory/adjustments', { ...body, quantity: '8' }).set('idempotency-key', key).expect(409);
  });

  it('concurrent removals never oversell', async () => {
    const s = await registerTenant(app);
    const { product, pcs } = await createHandle(s);
    await add(s, product.id, pcs, 'OPENING', '10').expect(201);
    const results = await Promise.all(Array.from({ length: 15 }, () => add(s, product.id, pcs, 'DAMAGE', '1')));
    expect(results.filter((r) => r.status === 201)).toHaveLength(10);
    expect(results.filter((r) => r.status === 422)).toHaveLength(5);
    expect((await stockOf(s, product.sku)).physicalQty).toBe('0.0000');
  });

  it('reservations reduce available stock, block removing reserved stock, and roll back atomically', async () => {
    const s = await registerTenant(app);
    const a = await createHandle(s);
    const b = await createHandle(s);
    await add(s, a.product.id, a.pcs, 'OPENING', '10').expect(201);
    await add(s, b.product.id, b.pcs, 'OPENING', '3').expect(201);

    const inv = app.get(InventoryService);
    const prisma = app.get(PrismaService);
    const ctx = { tenantId: s.tenantId, userId: s.userId, sessionId: 'x', role: 'BUSINESS_OWNER', permissions: new Set<string>(), platform: 'test', requestId: 'r' };
    const wh = (await s.api.get('/warehouses')).body[0].id;
    const D = (v: number) => new Prisma.Decimal(v);

    await prisma.$transaction((tx) => inv.reserve(tx, ctx, wh, [{ productId: a.product.id, baseQty: D(6) }], { type: 'order', id: 'o1' }));
    expect(await stockOf(s, a.product.sku)).toMatchObject({ physicalQty: '10.0000', reservedQty: '6.0000', availableQty: '4.0000' });

    // Cannot damage stock that is reserved
    expect((await add(s, a.product.id, a.pcs, 'DAMAGE', '5').expect(422)).body.code).toBe('STOCK_RESERVED');

    // Second order: A ok (4 avail) but B short (3 < 5): nothing must persist
    await expect(prisma.$transaction((tx) => inv.reserve(tx, ctx, wh, [
      { productId: a.product.id, baseQty: D(4) }, { productId: b.product.id, baseQty: D(5) },
    ], { type: 'order', id: 'o2' }))).rejects.toMatchObject({ response: { code: 'INSUFFICIENT_STOCK' } });
    expect((await stockOf(s, a.product.sku)).reservedQty).toBe('6.0000');

    await prisma.$transaction((tx) => inv.release(tx, ctx, { type: 'order', id: 'o1' }));
    expect((await stockOf(s, a.product.sku)).availableQty).toBe('10.0000');
  });

  it('database rejects edits to the ledger and impossible balances', async () => {
    const s = await registerTenant(app);
    const { product, pcs } = await createHandle(s);
    await add(s, product.id, pcs, 'OPENING', '5').expect(201);
    const raw = new PrismaClient();
    try {
      await expect(raw.stockMovement.updateMany({ where: { productId: product.id }, data: { reason: 'tamper' } })).rejects.toThrow(/append-only/);
      await expect(raw.stockMovement.deleteMany({ where: { productId: product.id } })).rejects.toThrow(/append-only/);
      await expect(raw.stockBalance.updateMany({ where: { productId: product.id }, data: { physicalQty: -1 } })).rejects.toThrow();
    } finally { await raw.$disconnect(); }
  });
});
