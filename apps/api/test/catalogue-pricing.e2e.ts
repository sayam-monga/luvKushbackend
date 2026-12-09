import { INestApplication } from '@nestjs/common';
import { createApp, createHandle, registerTenant, apiFor, addUser } from './helpers';

let app: INestApplication;
beforeAll(async () => { app = await createApp(); });
afterAll(async () => { await app.close(); });

describe('Products and units', () => {
  it('creates a multi-unit product and finds it by QR code', async () => {
    const s = await registerTenant(app);
    const { product } = await createHandle(s, 'CAB-HANDLE-1');
    expect(product.units).toEqual([
      expect.objectContaining({ unitCode: 'PCS', conversionFactor: '1.0000', sellingPrice: '12.0000', isBase: true }),
      expect.objectContaining({ unitCode: 'BOX', conversionFactor: '50.0000', sellingPrice: '500.0000', isBase: false }),
    ]);
    const scanned = await s.api.get('/products/by-code/QR-CAB-HANDLE-1').expect(200);
    expect(scanned.body.id).toBe(product.id);
    await s.api.get('/products/by-code/NOPE').expect(404);
    await s.api.post('/products', { sku: 'CAB-HANDLE-1', name: 'dup', taxRate: '18', baseUnitId: product.baseUnitId, baseSellingPrice: '1' }).expect(409);
  });

  it('rejects stale updates (offline edits never silently overwrite newer data)', async () => {
    const s = await registerTenant(app);
    const { product } = await createHandle(s);
    await s.api.patch(`/products/${product.id}`, { version: 1, name: 'Renamed on web' }).expect(200);
    const stale = await s.api.patch(`/products/${product.id}`, { version: 1, name: 'Renamed on Android offline' }).expect(409);
    expect(stale.body.code).toBe('STALE_VERSION');
    expect((await s.api.get(`/products/${product.id}`)).body.name).toBe('Renamed on web');
  });

  it('does not allow changing an existing unit conversion factor', async () => {
    const s = await registerTenant(app);
    const { product, pcs, box } = await createHandle(s);
    const res = await s.api.patch(`/products/${product.id}`, {
      version: 1, units: [{ unitId: pcs, conversionFactor: '1', sellingPrice: '12' }, { unitId: box, conversionFactor: '40', sellingPrice: '500' }],
    }).expect(400);
    expect(res.body.code).toBe('CONVERSION_IMMUTABLE');
  });

  it('price changes are audited', async () => {
    const s = await registerTenant(app);
    const { product, pcs, box } = await createHandle(s);
    await s.api.patch(`/products/${product.id}`, {
      version: 1, units: [{ unitId: pcs, conversionFactor: '1', sellingPrice: '13' }, { unitId: box, conversionFactor: '50', sellingPrice: '520' }],
    }).expect(200);
    const logs = await s.api.get(`/audit-logs?entityType=product&entityId=${product.id}`).expect(200);
    expect(logs.body.items.map((l: { action: string }) => l.action)).toEqual(['product.price_changed', 'product.created']);
    expect(logs.body.items[0].platform).toBe('web');
  });

  it('validates input with the shared contract', async () => {
    const s = await registerTenant(app);
    const res = await s.api.post('/products', { sku: 'a', name: '', taxRate: '150', baseUnitId: 'x', baseSellingPrice: '-1' }).expect(400);
    expect(res.body.issues.map((i: { path: string }) => i.path)).toEqual(expect.arrayContaining(['sku', 'name', 'taxRate', 'baseUnitId', 'baseSellingPrice']));
  });
});

describe('Pricing engine end to end', () => {
  it('applies the hierarchy: default → category list → customer list → negotiated', async () => {
    const s = await registerTenant(app);
    const { product, pcs, box } = await createHandle(s);
    const cust = (await s.api.post('/customers', { name: 'Gupta Traders' }).expect(201)).body;
    const q = (unitId: string) => s.api.get(`/pricing/resolve?customerId=${cust.id}&productId=${product.id}&unitId=${unitId}`).expect(200);

    expect((await q(box)).body).toMatchObject({ unitPrice: '500.0000', source: 'DEFAULT', taxRate: '18.0000' });

    const catList = (await s.api.post('/price-lists', { name: 'Retailers' }).expect(201)).body;
    await s.api.put(`/price-lists/${catList.id}/items`, { items: [{ productId: product.id, unitId: box, price: '480' }] }).expect(200);
    const cat = (await s.api.post('/customer-categories', { name: 'Retail', priceListId: catList.id }).expect(201)).body;
    await s.api.patch(`/customers/${cust.id}`, { version: 1, categoryId: cat.id }).expect(200);
    expect((await q(box)).body).toMatchObject({ unitPrice: '480.0000', source: 'CATEGORY_PRICE_LIST' });

    const custList = (await s.api.post('/price-lists', { name: 'Gupta special' }).expect(201)).body;
    await s.api.put(`/price-lists/${custList.id}/items`, { items: [{ productId: product.id, unitId: box, price: '470', discountPercent: '2' }] }).expect(200);
    await s.api.patch(`/customers/${cust.id}`, { version: 2, priceListId: custList.id }).expect(200);
    expect((await q(box)).body).toMatchObject({ unitPrice: '470.0000', discount: '2.0000', source: 'CUSTOMER_PRICE_LIST' });

    await s.api.put(`/customers/${cust.id}/prices`, { items: [{ productId: product.id, unitId: box, price: '460' }] }).expect(200);
    expect((await q(box)).body).toMatchObject({ unitPrice: '460.0000', source: 'CUSTOMER_PRODUCT' });

    // Per-unit: PCS still uses the default since no override exists for it
    expect((await q(pcs)).body).toMatchObject({ unitPrice: '12.0000', source: 'DEFAULT' });
  });

  it('a price changed on Android is used by web straight away', async () => {
    const owner = await registerTenant(app);
    const android = apiFor(app, owner.token, 'owner-android');
    const { product, pcs } = await createHandle(owner);
    const cust = (await owner.api.post('/customers', { name: 'Parity Co' }).expect(201)).body;
    await android.put(`/customers/${cust.id}/prices`, { items: [{ productId: product.id, unitId: pcs, price: '11.25' }] }).expect(200);
    const web = await owner.api.get(`/pricing/resolve?customerId=${cust.id}&productId=${product.id}&unitId=${pcs}`).expect(200);
    expect(web.body.unitPrice).toBe('11.2500');
  });

  it('sales users can read prices but not manage them', async () => {
    const owner = await registerTenant(app);
    const sales = await addUser(app, owner, 'SALES');
    const { product, pcs } = await createHandle(owner);
    const cust = (await owner.api.post('/customers', { name: 'XY Stores' }).expect(201)).body;
    await sales.api.get(`/pricing/resolve?customerId=${cust.id}&productId=${product.id}&unitId=${pcs}`).expect(200);
    await sales.api.put(`/customers/${cust.id}/prices`, { items: [{ productId: product.id, unitId: pcs, price: '1' }] }).expect(403);
  });
});
