// Visual check on the react-native-web build (NOT a device). Usage:
//   npx expo start --web --port 8083   (other terminal; API on :4000)
//   node scripts/screenshots.mjs [outDir] [round]
// All data lives in a dedicated test business ("Screenshot Test Co"); the demo tenant is never touched.
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';

// Playwright is a dev dependency of the web app in this monorepo; resolve it from there (override with PLAYWRIGHT_FROM).
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM ?? new URL('../../owner-web/package.json', import.meta.url).pathname)('playwright');

const BASE = process.env.APP_URL ?? 'http://localhost:8083';
const API = process.env.API_URL ?? 'http://localhost:4000/api/v1';
const out = path.resolve(process.argv[2] ?? 'screenshots');
const round = process.argv[3] ?? 'r1';
fs.mkdirSync(out, { recursive: true });

const call = async (token, method, p, body) => {
  const r = await fetch(`${API}${p}`, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); return t ? JSON.parse(t) : null;
};

const OWNER = { email: 'shots-owner@wholesaleos.local', password: 'shots-owner-pass-1' };
const WORKER = { email: 'shots-worker@wholesaleos.local', password: 'shots-worker-pass-1' };
let ownerLogin = await call(null, 'POST', '/auth/login', OWNER);
if (ownerLogin?.status !== 'authenticated') {
  await call(null, 'POST', '/auth/register-tenant', { businessName: 'Screenshot Test Co', slug: 'screenshot-test-co', ownerName: 'Shots Owner', email: OWNER.email, password: OWNER.password });
  ownerLogin = await call(null, 'POST', '/auth/login', OWNER);
}
const owner = ownerLogin.accessToken;
if ((await call(owner, 'GET', '/products?pageSize=1')).total === 0) {
  // Registration seeds the standard units
  const units = await call(owner, 'GET', '/units');
  const pcs = units.find((u) => u.code === 'PCS'), box = units.find((u) => u.code === 'BOX');
  const defs = [['HNG-AUTO-35', 'Auto Hinge 35mm', 20], ['HDL-SS-96', 'SS Cabinet Handle 96mm', 50], ['SLD-CH-450', 'Soft Close Channel 450mm', 10], ['KNB-BRS-32', 'Brass Knob 32mm', 25]];
  for (const [sku, name, f] of defs) await call(owner, 'POST', '/products', { sku, name, baseUnitId: pcs.id, baseSellingPrice: '10', additionalUnits: [{ unitId: box.id, conversionFactor: String(f), sellingPrice: String(10 * f) }], barcodes: [`QR-${sku}`] });
  for (const n of ['Sharma Hardware', 'Gupta Interiors', 'Verma Traders', 'Mehta Furnishing']) await call(owner, 'POST', '/customers', { name: n });
  await call(owner, 'POST', '/users', { name: 'Ravi Kumar', email: WORKER.email, password: WORKER.password, role: 'WAREHOUSE_WORKER' });
}
const products = (await call(owner, 'GET', '/products?pageSize=10')).items;
const customers = (await call(owner, 'GET', '/customers?pageSize=5')).items;
const base = (p) => p.units.find((u) => u.isBase);
const code = (p) => p.barcodes[0] ?? p.sku;
for (const p of products) await call(owner, 'POST', '/inventory/adjustments', { productId: p.id, unitId: base(p).unitId, operation: 'STOCK_ADD', quantity: '50' });
const mk = (cust, urgent, notes, lines) => call(owner, 'POST', '/orders', { customerId: customers[cust % customers.length].id, isUrgent: urgent, notes, items: lines.map(([i, q]) => ({ productId: products[i].id, unitId: base(products[i]).unitId, quantity: String(q) })) });

// Start from an empty queue in the test business
const q = await call(owner, 'GET', '/orders?statuses=PENDING,PICKING&pageSize=100');
for (const o of q.items) await call(owner, 'POST', `/orders/${o.id}/cancel`, { reason: 'screenshot reset' });
const urgent = await mk(0, true, 'Customer collects at 4 pm. Keep boxes sealed.', [[0, 2], [1, 1], [2, 2]]);
await mk(1, false, undefined, [[1, 3], [3, 1]]);

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
// The API only allows CORS from CORS_ORIGINS (default http://localhost:3000). Native apps are not affected;
// for this browser-only check the CORS headers are added in the test browser instead of touching the API.
await ctx.route(`${new URL(API).origin}/**`, async (route) => {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
  const res = await route.fetch();
  return route.fulfill({ response: res, headers: { ...res.headers(), ...cors } });
});
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
const shot = async (name) => { await page.waitForTimeout(800); await page.screenshot({ path: path.join(out, `${round}-${name}.png`) }); console.log('saved', name); };
const btn = (name, exact = true) => page.getByRole('button', { name, exact }).first();

page.setDefaultTimeout(15000);
try {
await page.goto(BASE, { waitUntil: 'networkidle' });
await shot('01-login');
await page.getByLabel('Email').fill(WORKER.email);
await page.getByLabel('Password').fill(WORKER.password);
await btn('Sign in').click();
await page.getByText('Waiting to be packed').first().waitFor({ timeout: 20000 });
await shot('02-queue');

// Live alert: create an order while the app is open
const t0 = Date.now();
await mk(2, true, undefined, [[0, 1], [2, 1]]);
await page.getByText('NEW ORDER').waitFor({ timeout: 5000 });
console.log(`alert appeared ${Date.now() - t0} ms after order creation`);
await shot('03-alert-urgent');
await btn('Later').click();
await page.waitForTimeout(500);
await mk(3, false, undefined, [[1, 2]]);
await page.getByText('NEW ORDER').waitFor({ timeout: 5000 });
await mk(0, false, undefined, [[2, 2]]);
await page.waitForTimeout(800);
await shot('04-alert-queued');
await btn('Later').click(); await page.waitForTimeout(300);
await btn('Later').click(); await page.waitForTimeout(500);
await shot('05-queue-after');

// Order detail then packing
await page.getByText(urgent.number).first().click();
await page.getByText('Start packing').first().waitFor();
await shot('06-order-detail');
await btn('Start packing').click();
await page.getByText('SCAN', { exact: true }).first().waitFor();
await shot('07-packing-start');

await btn('SCAN').click();
await page.getByLabel('Type code').fill(code(products[0]));
await btn('Add').click();
await page.waitForTimeout(900);
await shot('08-scan-ok');
await page.getByLabel('Type code').fill(code(products[3]));   // not on this order
await btn('Add').click();
await page.waitForTimeout(900);
await shot('09-scan-wrong-item');
await page.getByLabel('Type code').fill('NO-SUCH-CODE');
await btn('Add').click();
await page.waitForTimeout(900);
await shot('10-scan-unknown');
await page.getByLabel('Type code').fill(code(products[0]));
await btn('Add').click(); await page.waitForTimeout(800);
await page.getByLabel('Type code').fill(code(products[0]));
await btn('Add').click(); await page.waitForTimeout(900);
await shot('11-scan-already-complete');
await btn('Done').click();
await page.waitForTimeout(500);
await shot('12-packing-midway');

// Line sheet: stepper, then short
await page.getByText(products[1].name).first().click();
await page.waitForTimeout(500);
await shot('13-line-sheet');
await btn("Can't find all of it").click();
await page.getByRole('button', { name: 'Damaged', exact: true }).click();
await shot('14-short-reasons');
await btn('Mark short').click();
await page.waitForTimeout(800);

// Early ORDER READY -> server's open list
await btn('ORDER READY').click();
await page.getByText('Not finished yet').waitFor();
await shot('15-ready-early-open-list');
await btn('Back to packing').click();
await page.waitForTimeout(400);

// Finish the last line by typing the count
await page.getByText(products[2].name).first().click();
await page.getByLabel('Type count').fill('2');
await btn('Save 2 ' + base(products[2]).unitCode + ' packed').click();
await page.waitForTimeout(900);
await shot('16-packing-all-done');
await btn('ORDER READY').click();
await page.getByText('Order ready?').waitFor();
await shot('17-ready-confirm');
await page.getByRole('button', { name: 'Order ready', exact: true }).last().click();
await page.getByText('Order ready for dispatch').waitFor();
await shot('18-ready-success');
await btn('Back to orders').click();
await page.waitForTimeout(800);

// Cancelled mid-packing
const c = await mk(1, false, undefined, [[0, 1]]);
await page.getByText('NEW ORDER').waitFor({ timeout: 5000 }).catch(() => {});
await btn('START PACKING').click().catch(() => {});
await page.getByText('SCAN', { exact: true }).first().waitFor();
await call(owner, 'POST', `/orders/${c.id}/cancel`, { reason: 'customer changed mind' });
await page.getByText('ORDER CANCELLED').waitFor({ timeout: 5000 });
await shot('19-cancelled');
await btn('Back to orders').click();
await page.waitForTimeout(600);

// Add stock
await page.getByRole('tab', { name: /Add stock/ }).click();
await page.waitForTimeout(600);
await shot('20-stock-choose');
await page.getByLabel('Search by name or SKU').fill('hinge');
await page.waitForTimeout(1200);
await shot('21-stock-search');
await page.getByRole('button', { name: /Auto Hinge/ }).first().click();
await page.waitForTimeout(500);
await btn('Scan packages').click();
for (let i = 0; i < 3; i++) { await page.getByLabel('Type code').fill(code(products[0])); await btn('Add').click(); await page.waitForTimeout(1000); }
await shot('22-stock-scanning');
await page.getByLabel('Type code').fill(code(products[1]));
await btn('Add').click(); await page.waitForTimeout(900);
await shot('23-stock-wrong-product');
await btn('Done').click(); await page.waitForTimeout(500);
await shot('24-stock-counter');
await btn(/^Add 3/, false).click();
await page.getByText('Add to stock?').waitFor();
await shot('25-stock-confirm');
await page.getByRole('button', { name: /^Add 3/ }).last().click();
await page.getByText('Stock added').waitFor();
await shot('26-stock-success');

await page.getByRole('tab', { name: /History/ }).click(); await page.waitForTimeout(1000);
await shot('27-history');
await page.getByRole('tab', { name: /Account/ }).click(); await page.waitForTimeout(800);
await shot('28-account');
await page.getByRole('tab', { name: /Orders/ }).click(); await page.waitForTimeout(800);
await shot('29-queue-final');

} catch (e) {
  await page.screenshot({ path: path.join(out, `${round}-FAIL.png`) });
  console.log('FAILED:', String(e.message).split('\n')[0], '\n', [...new Set(errors)].join('\n'));
  await browser.close(); process.exit(1);
}
console.log(errors.length ? `\nBrowser errors:\n${[...new Set(errors)].join('\n')}` : '\nNo browser errors');
await browser.close();
