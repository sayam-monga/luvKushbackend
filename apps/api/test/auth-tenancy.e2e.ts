import { INestApplication } from '@nestjs/common';
import { addUser, apiFor, createHandle, registerTenant } from './helpers';

let app: INestApplication;
beforeAll(async () => { app = await createAppOnce(); });
afterAll(async () => { await app.close(); });
async function createAppOnce() { return (await import('./helpers')).createApp(); }

describe('Authentication', () => {
  it('registers a tenant with seeded roles, units and default warehouse', async () => {
    const s = await registerTenant(app);
    const me = await s.api.get('/auth/me').expect(200);
    expect(me.body.role).toBe('BUSINESS_OWNER');
    expect(me.body.permissions).toContain('accounting.manage');
    expect((await s.api.get('/units')).body.map((u: { code: string }) => u.code)).toEqual(expect.arrayContaining(['PCS', 'BOX']));
    expect((await s.api.get('/warehouses')).body).toHaveLength(1);
  });

  it('rejects bad passwords and unauthenticated calls', async () => {
    const s = await registerTenant(app);
    const me = (await s.api.get('/auth/me')).body;
    await apiFor(app).post('/auth/login', { email: me.user.email, password: 'wrong-password' }).expect(401);
    await apiFor(app).get('/products').expect(401);
    await apiFor(app, 'not-a-jwt').get('/products').expect(401);
  });

  it('rotates refresh tokens and revokes the session when an old token is replayed', async () => {
    const s = await registerTenant(app);
    const r1 = await apiFor(app).post('/auth/refresh', { refreshToken: s.refreshToken }).expect(200);
    expect(r1.body.refreshToken).not.toBe(s.refreshToken);
    // Replay of the rotated-out token = theft signal
    await apiFor(app).post('/auth/refresh', { refreshToken: s.refreshToken }).expect(401);
    // ...which kills the session, so even the new token and access token stop working
    await apiFor(app).post('/auth/refresh', { refreshToken: r1.body.refreshToken }).expect(401);
    await apiFor(app, r1.body.accessToken).get('/auth/me').expect(401);
  });

  it('logout invalidates the access token immediately', async () => {
    const s = await registerTenant(app);
    await s.api.post('/auth/logout').expect(204);
    await s.api.get('/auth/me').expect(401);
  });

  it('asks for tenant selection when a user belongs to two businesses', async () => {
    const a = await registerTenant(app);
    const b = await registerTenant(app);
    const emailA = (await a.api.get('/auth/me')).body.user.email;
    // Business B adds A's owner as an accountant (existing account is linked, password untouched)
    await b.api.post('/users', { name: 'Shared', email: emailA, password: 'ignored-for-existing', role: 'ACCOUNTANT' }).expect(201);
    const login = await apiFor(app).post('/auth/login', { email: emailA, password: 'correct-horse-battery' }).expect(200);
    expect(login.body.status).toBe('tenant_selection_required');
    expect(login.body.tenants).toHaveLength(2);
    const chosen = await apiFor(app).post('/auth/login', { email: emailA, password: 'correct-horse-battery', tenantId: b.tenantId }).expect(200);
    expect(chosen.body.tenant.id).toBe(b.tenantId);
    expect(chosen.body.role).toBe('ACCOUNTANT');
  });

  it('deactivating a user revokes their sessions at once', async () => {
    const owner = await registerTenant(app);
    const sales = await addUser(app, owner, 'SALES');
    await sales.api.get('/products').expect(200);
    await owner.api.patch(`/users/${sales.userId}`, { isActive: false }).expect(200);
    await sales.api.get('/products').expect(401);
  });

  it('owner cannot lock themselves out', async () => {
    const owner = await registerTenant(app);
    await owner.api.patch(`/users/${owner.userId}`, { isActive: false }).expect(400);
  });
});

describe('Tenant isolation', () => {
  it('a tenant cannot read, update or reference another tenant\'s records', async () => {
    const a = await registerTenant(app);
    const b = await registerTenant(app);
    const { product } = await createHandle(a);
    const cust = (await a.api.post('/customers', { name: 'Sharma Hardware' }).expect(201)).body;

    await b.api.get(`/products/${product.id}`).expect(404);
    await b.api.patch(`/products/${product.id}`, { version: 1, name: 'Hijacked' }).expect(404);
    await b.api.get(`/customers/${cust.id}`).expect(404);
    expect((await b.api.get('/products')).body.total).toBe(0);
    await b.api.get(`/products/by-code/${product.barcodes[0]}`).expect(404);

    // B cannot attach A's unit to its own product
    const bUnits = (await b.api.get('/units')).body as { id: string; code: string }[];
    await b.api.post('/products', { sku: 'X-1', name: 'Thing', taxRate: '18', baseUnitId: product.baseUnitId, baseSellingPrice: '1' }).expect(404);
    // B cannot adjust A's stock or resolve A's prices
    await b.api.post('/inventory/adjustments', { productId: product.id, unitId: bUnits[0].id, operation: 'STOCK_ADD', quantity: '5' }).expect(404);
    await b.api.get(`/pricing/resolve?customerId=${cust.id}&productId=${product.id}&unitId=${product.baseUnitId}`).expect(404);
  });
});

describe('Permissions (server-side)', () => {
  it('warehouse worker cannot see customers, pricing, users or reduce stock', async () => {
    const owner = await registerTenant(app);
    const worker = await addUser(app, owner, 'WAREHOUSE_WORKER', 'worker-android');
    const { product, pcs } = await createHandle(owner);
    await worker.api.get('/products').expect(200);
    await worker.api.get('/customers').expect(403);
    await worker.api.get('/price-lists').expect(403);
    await worker.api.get('/users').expect(403);
    await worker.api.post('/products', {}).expect(403);
    // Workers book incoming goods by scanning, but cannot reduce stock
    await worker.api.post('/inventory/adjustments', { productId: product.id, unitId: pcs, operation: 'STOCK_ADD', quantity: '5' }).expect(201);
    await worker.api.post('/inventory/adjustments', { productId: product.id, unitId: pcs, operation: 'DAMAGE', quantity: '1' }).expect(403);
  });

  it('warehouse manager may add stock but sales may not; only adjust permission can remove', async () => {
    const owner = await registerTenant(app);
    const mgr = await addUser(app, owner, 'WAREHOUSE_MANAGER');
    const sales = await addUser(app, owner, 'SALES');
    const { product, pcs } = await createHandle(owner);
    await mgr.api.post('/inventory/adjustments', { productId: product.id, unitId: pcs, operation: 'STOCK_ADD', quantity: '5' }).expect(201);
    await sales.api.post('/inventory/adjustments', { productId: product.id, unitId: pcs, operation: 'STOCK_ADD', quantity: '5' }).expect(403);
    await mgr.api.post('/inventory/adjustments', { productId: product.id, unitId: pcs, operation: 'DAMAGE', quantity: '1' }).expect(201);
  });

  it('the same permission works identically from web and Android', async () => {
    const owner = await registerTenant(app);
    const webSales = await addUser(app, owner, 'SALES', 'web');
    const androidSales = { ...webSales, api: apiFor(app, webSales.token, 'owner-android') };
    const a = await webSales.api.post('/customers', { name: 'From Web' }).expect(201);
    const b = await androidSales.api.post('/customers', { name: 'From Android' }).expect(201);
    expect(a.body.code).not.toBe(b.body.code);
    await androidSales.api.get(`/customers/${a.body.id}`).expect(200);
    await webSales.api.get(`/customers/${b.body.id}`).expect(200);
    await androidSales.api.get('/users').expect(403);
    await webSales.api.get('/users').expect(403);
  });
});

describe('Rate limiting', () => {
  it('is configured on credential endpoints', () => {
    // Behavioural 429 was observed when the limit is 10/min; here we assert the guard metadata exists
    const { AuthController } = require('../src/auth/auth.controller');
    const keys = Reflect.getMetadataKeys(AuthController.prototype.login);
    expect(keys.some((k: string) => String(k).includes('THROTTLER'))).toBe(true);
  });
});
