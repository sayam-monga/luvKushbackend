/**
 * Dev-only seed: a demo hardware distributor with sample products and customers.
 * Goes through the real HTTP API so seeded data obeys every business rule.
 * Usage: start the API, then `pnpm seed`.
 */
const BASE = process.env.API_URL ?? 'http://localhost:4000/api/v1';
const EMAIL = 'demo-owner@wholesaleos.local';
const PASSWORD = 'demo-password-123';

async function call(path: string, method: string, body?: unknown, token?: string) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'content-type': 'application/json', 'x-client-platform': 'other', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${JSON.stringify(json)}`);
  return json;
}

async function main() {
  let auth = await call('/auth/login', 'POST', { email: EMAIL, password: PASSWORD }).catch(() => null);
  if (auth) { console.log('Demo tenant already seeded.'); return; }
  auth = await call('/auth/register-tenant', 'POST', {
    businessName: 'Demo Hardware & Decor', slug: 'demo-hardware', ownerName: 'Demo Owner', email: EMAIL, password: PASSWORD, stateCode: '07',
  });
  const t = auth.accessToken as string;
  const units: { id: string; code: string }[] = await call('/units', 'GET', undefined, t);
  const u = (c: string) => units.find((x) => x.code === c)!.id;
  const hw = await call('/categories', 'POST', { name: 'Cabinet Hardware' }, t);
  const decor = await call('/categories', 'POST', { name: 'Home Decor' }, t);
  const brand = await call('/brands', 'POST', { name: 'Ozone' }, t);
  const products = [
    { sku: 'HDL-SS-96', name: 'SS Cabinet Handle 96mm', categoryId: hw.id, brandId: brand.id, hsnCode: '8302', taxRate: '18', baseUnitId: u('PCS'), baseSellingPrice: '12', additionalUnits: [{ unitId: u('BOX'), conversionFactor: '50', sellingPrice: '500' }], lowStockThreshold: '100' },
    { sku: 'HNG-AUTO-35', name: 'Auto Hinge 35mm', categoryId: hw.id, brandId: brand.id, hsnCode: '8302', taxRate: '18', baseUnitId: u('PCS'), baseSellingPrice: '45', additionalUnits: [{ unitId: u('BOX'), conversionFactor: '20', sellingPrice: '850' }], lowStockThreshold: '40' },
    { sku: 'CHN-TEL-18', name: 'Telescopic Channel 18in', categoryId: hw.id, hsnCode: '8302', taxRate: '18', baseUnitId: u('SET'), baseSellingPrice: '210', lowStockThreshold: '10' },
    { sku: 'WALL-CLK-12', name: 'Wooden Wall Clock 12in', categoryId: decor.id, hsnCode: '9105', taxRate: '18', baseUnitId: u('PCS'), baseSellingPrice: '650' },
  ];
  for (const p of products) {
    const created = await call('/products', 'POST', { ...p, barcodes: [`QR-${p.sku}`] }, t);
    await call('/inventory/adjustments', 'POST', { productId: created.id, unitId: p.baseUnitId, operation: 'OPENING', quantity: '250' }, t);
  }
  for (const name of ['Sharma Hardware Store', 'Gupta Furniture Works', 'Kapoor Interiors']) {
    await call('/customers', 'POST', { name, paymentTermsDays: 30, creditLimit: '200000' }, t);
  }
  console.log(`Seeded. Login: ${EMAIL} / ${PASSWORD}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
