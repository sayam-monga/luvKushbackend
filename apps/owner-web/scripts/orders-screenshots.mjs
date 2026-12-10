// End-to-end check of orders, live alerts and QR labels against the live API (demo tenant, dev data only).
// The owner works in the browser; the warehouse worker is driven through the API, like the worker app would.
// Usage: WEB_URL=http://localhost:3100 node scripts/orders-screenshots.mjs
import { chromium } from 'playwright';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = process.env.WEB_URL ?? 'http://localhost:3100';
const API = process.env.API_URL ?? 'http://localhost:4000/api/v1';
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'screenshots', 'orders');
mkdirSync(OUT, { recursive: true });

const problems = [];
const ok = [];
const check = (cond, msg) => (cond ? ok.push(msg) : problems.push(`FAILED: ${msg}`));

// ───────────── API helpers (the worker) ─────────────
async function login(email, password) {
  const r = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) });
  if (!r.ok) throw new Error(`login ${email}: ${r.status}`);
  return (await r.json()).accessToken;
}
async function call(token, method, path, body) {
  const r = await fetch(`${API}${path}`, {
    method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  const data = text ? JSON.parse(text) : null;
  if (!r.ok) throw Object.assign(new Error(`${method} ${path}: ${r.status} ${text.slice(0, 200)}`), { data, status: r.status });
  return data;
}
const ownerToken = await login('demo-owner@wholesaleos.local', 'demo-password-123');
let workerToken;
try {
  workerToken = await login('demo-worker@wholesaleos.local', 'demo-worker-123');
} catch {
  await call(ownerToken, 'POST', '/users', { name: 'Demo Worker', email: 'demo-worker@wholesaleos.local', password: 'demo-worker-123', role: 'WAREHOUSE_WORKER' });
  workerToken = await login('demo-worker@wholesaleos.local', 'demo-worker-123');
}
const products = (await call(ownerToken, 'GET', '/products?pageSize=50')).items;
const bySku = (sku) => products.find((p) => p.sku === sku);
const codeOf = (p) => p.barcodes[0] ?? p.sku;

// ───────────── browser ─────────────
const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
// Expected 4xx from the negative tests (stock shortage, unknown code, packing conflict) are listed, not failed
const httpErrors = [];
page.on('response', (r) => { if (r.status() >= 400) httpErrors.push(`${r.status()} ${r.request().method()} ${r.url().replace(/^https?:\/\/[^/]+/, '')}`); });
const settle = () => page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => undefined);
const shot = async (name, full = true) => {
  await page.waitForTimeout(350);
  await page.screenshot({ path: join(OUT, `${name}.png`), fullPage: full });
  console.log('shot', name);
};
const step = async (name, fn) => {
  try { await fn(); } catch (e) { problems.push(`${name}: ${e.message.split('\n')[0]}`); await shot(`ERROR-${name}`).catch(() => undefined); }
};

await page.goto(`${BASE}/login`);
await page.fill('#email', 'demo-owner@wholesaleos.local');
await page.fill('#password', 'demo-password-123');
await page.getByRole('button', { name: /sign in/i }).click();
await page.waitForURL(/dashboard/);
await settle();

async function pickCustomer(name) {
  await page.fill('#ord-customer', name);
  await page.getByRole('option', { name: new RegExp(name) }).first().waitFor();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement?.getAttribute('placeholder') === 'Name, SKU or scan barcode');
}
async function addLine(n, search, quantity) {
  const products = page.getByPlaceholder('Name, SKU or scan barcode');
  await products.nth(n - 1).fill(search);
  await page.getByRole('option', { name: new RegExp(search) }).first().waitFor();
  await page.keyboard.press('Enter');
  await page.waitForFunction((l) => document.activeElement?.getAttribute('aria-label') === l, `Quantity line ${n}`);
  await page.getByLabel(`Quantity line ${n}`).fill(String(quantity));
  await page.keyboard.press('Enter');
}
const orderIdFromUrl = () => page.url().split('/orders/')[1].split(/[?#]/)[0];

let orderA; // created by the owner, packed by the worker via API, billed by the owner
let orderB; // packed by the owner in the browser

await step('stock-error', async () => {
  await page.goto(`${BASE}/orders/new`);
  await settle();
  await pickCustomer('Sharma');
  await addLine(1, 'Hinge', 99999);
  await page.getByRole('button', { name: 'Send to warehouse' }).click();
  await page.getByText(/Only [\d.,]+ PCS available|Out of stock|Only [\d.,]+ .* available/).first().waitFor({ timeout: 8000 });
  check(true, 'INSUFFICIENT_STOCK is shown on the product line');
  await shot('02-new-order-stock-error');
});

await step('new-order', async () => {
  await page.goto(`${BASE}/orders/new`);
  await settle();
  await pickCustomer('Sharma');
  await addLine(1, 'Hinge', 3);
  await addLine(2, 'Clock', 2);
  await page.getByLabel('Urgent').check();
  await page.fill('#ord-notes', 'Pack the clocks in separate cartons');
  await settle();
  await shot('01-new-order');
  await page.getByRole('button', { name: 'Send to warehouse' }).click();
  await page.waitForURL(/\/orders\/[0-9a-f-]{36}$/, { timeout: 90_000 });
  await settle();
  orderA = orderIdFromUrl();
  await page.getByText('Sent to warehouse').waitFor();
  await shot('03-order-pending');
});

await step('list', async () => {
  await page.goto(`${BASE}/orders`);
  await settle();
  await page.getByText('0 of 2 packed').first().waitFor();
  await shot('04-orders-to-pack');
});

// Worker starts packing via the API; the owner's open order page must update by itself
await step('live-packing', async () => {
  await page.goto(`${BASE}/orders/${orderA}`);
  await settle();
  await page.waitForTimeout(800); // socket connected
  await call(workerToken, 'POST', `/orders/${orderA}/start`, { takeover: false });
  const hinge = bySku('HNG-AUTO-35');
  await call(workerToken, 'POST', `/orders/${orderA}/scan`, { code: codeOf(hinge) });
  await call(workerToken, 'POST', `/orders/${orderA}/scan`, { code: codeOf(hinge) });
  await page.getByText(/Packing by/).first().waitFor({ timeout: 8000 });
  check(true, 'Owner page switched to "Packing by" live, without reload');
  await shot('05-order-packing-live');
});

await step('live-ready-toast', async () => {
  const hinge = bySku('HNG-AUTO-35');
  const clock = bySku('WALL-CLK-12');
  await call(workerToken, 'POST', `/orders/${orderA}/scan`, { code: codeOf(hinge) });
  const { order: o } = await call(workerToken, 'POST', `/orders/${orderA}/scan`, { code: codeOf(clock) });
  const clockLine = o.items.find((i) => i.productId === clock.id);
  await call(workerToken, 'POST', `/orders/${orderA}/items/${clockLine.id}/short`, { reason: 'Only one in the rack' });
  await page.goto(`${BASE}/dashboard`);
  await settle();
  await page.waitForTimeout(800);
  await call(workerToken, 'POST', `/orders/${orderA}/ready`);
  const toast = page.getByRole('status').filter({ hasText: /is ready/ });
  await toast.first().waitFor({ timeout: 8000 });
  check(true, 'order.ready toast appeared on the owner dashboard');
  await page.waitForFunction(() => /unread/.test(document.querySelector('[aria-haspopup=dialog]')?.getAttribute('aria-label') ?? ''), null, { timeout: 8000 });
  check(true, 'Bell shows an unread count');
  await shot('06-toast-and-bell', false);
  await page.locator('aside').getByRole('button', { name: /Notifications/ }).click();
  await page.getByRole('dialog', { name: 'Notifications' }).waitFor();
  await shot('07-notifications-open', false);
  await page.getByRole('dialog', { name: 'Notifications' }).getByRole('button', { name: /Order ready/ }).first().click();
  await page.waitForURL(new RegExp(`/orders/${orderA}`));
  await settle();
  await page.getByText('Create and post bill').waitFor();
  await shot('08-order-ready');
});

await step('bill', async () => {
  await page.getByRole('button', { name: 'Create and post bill' }).click();
  await page.waitForURL(/\/invoices\/[0-9a-f-]{36}/);
  await settle();
  await shot('09-bill-from-order');
  await page.goto(`${BASE}/orders/${orderA}`);
  await settle();
  await page.getByRole('link', { name: 'View bill' }).waitFor();
  await shot('10-order-billed');
});

// Owner packs an order himself in the browser
await step('pack-myself', async () => {
  const body = { customerId: (await call(ownerToken, 'GET', '/customers?search=Sharma')).items[0].id, isUrgent: false, items: [
    { productId: bySku('HDL-SS-96').id, unitId: bySku('HDL-SS-96').baseUnitId, quantity: '2' },
    { productId: bySku('CHN-TEL-18').id, unitId: bySku('CHN-TEL-18').baseUnitId, quantity: '3' },
  ] };
  orderB = (await call(ownerToken, 'POST', '/orders', body)).id;
  await page.goto(`${BASE}/orders/${orderB}`);
  await settle();
  await page.getByRole('button', { name: 'Pack it myself' }).click();
  const scan = page.getByLabel('Package code');
  await scan.waitFor();
  await scan.fill(codeOf(bySku('HDL-SS-96')));
  await scan.press('Enter');
  await page.getByText(/1 of 2/).first().waitFor();
  await scan.fill('NOT-A-CODE');
  await scan.press('Enter');
  await page.getByText(/does not match any product/).waitFor();
  await page.getByRole('button', { name: /One more SS Cabinet/ }).click();
  await page.getByText('Packed', { exact: true }).first().waitFor();
  await shot('11-packing-panel');
  await page.getByRole('button', { name: "Can't find all" }).first().click();
  await page.getByRole('button', { name: 'Not enough in stock' }).click();
  await shot('12-short-dialog', false);
  await page.getByRole('button', { name: 'Mark short' }).click();
  await page.getByRole('button', { name: 'Order ready' }).waitFor();
  await page.waitForFunction(() => !document.querySelector('button:disabled')?.textContent?.includes('Order ready'));
  await page.getByRole('button', { name: 'Order ready' }).click();
  await page.getByText('Create and post bill').waitFor();
  check((await page.getByRole('status').filter({ hasText: /is ready/ }).count()) === 0, 'No toast for the owner\'s own "Order ready"');
  await shot('13-packed-by-owner-ready');
});

// Takeover: worker is packing, owner asks to pack it himself
await step('takeover', async () => {
  const body = { customerId: (await call(ownerToken, 'GET', '/customers?search=Sharma')).items[0].id, isUrgent: true, items: [
    { productId: bySku('HNG-AUTO-35').id, unitId: bySku('HNG-AUTO-35').baseUnitId, quantity: '1' },
  ] };
  const id = (await call(ownerToken, 'POST', '/orders', body)).id;
  await call(workerToken, 'POST', `/orders/${id}/start`, { takeover: false });
  await page.goto(`${BASE}/orders/${id}`);
  await settle();
  await page.getByRole('button', { name: 'Pack it myself' }).click();
  await page.getByRole('dialog', { name: 'Take over packing?' }).waitFor();
  await shot('14-takeover-confirm', false);
  await page.getByRole('button', { name: 'Take over' }).click();
  await page.getByLabel('Package code').waitFor();
  check(true, 'Take over switches to the packing panel');
  // Leave it cancelled so it does not hold stock
  await page.getByRole('button', { name: 'Cancel order' }).click();
  await page.getByRole('button', { name: 'Entered by mistake' }).click();
  await shot('15-cancel-dialog', false);
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel order' }).click();
  await page.getByText('Reserved stock has been released').waitFor();
  await shot('16-order-cancelled');
});

await step('lists-and-tiles', async () => {
  await page.goto(`${BASE}/orders?tab=all`);
  await settle();
  await shot('17-orders-all');
  await page.goto(`${BASE}/orders?tab=ready`);
  await settle();
  await shot('18-orders-ready');
  await page.goto(`${BASE}/dashboard`);
  await settle();
  await page.getByText('Orders to pack').waitFor();
  await shot('19-dashboard');
  const cust = (await call(ownerToken, 'GET', '/customers?search=Sharma')).items[0].id;
  await page.goto(`${BASE}/customers/${cust}?tab=orders`);
  await settle();
  await shot('20-customer-orders');
});

// ───────────── labels ─────────────
async function decodeElement(locator) {
  const png = PNG.sync.read(await locator.screenshot());
  const res = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  return res?.data ?? null;
}

await step('labels', async () => {
  const ids = [bySku('HNG-AUTO-35').id, bySku('WALL-CLK-12').id].join(',');
  await page.goto(`${BASE}/products/labels?ids=${ids}`);
  await settle();
  await page.getByLabel(/Copies of Auto Hinge/).fill('3');
  await settle();
  await shot('21-labels-medium');
  for (const p of [bySku('HNG-AUTO-35'), bySku('WALL-CLK-12')]) {
    const svg = page.locator(`[data-testid=label-preview] svg[data-qr="${codeOf(p)}"]`).first();
    const got = await decodeElement(svg);
    check(got === codeOf(p), `Preview QR for ${p.sku} decodes to "${got}" (expected ${codeOf(p)})`);
  }
  await page.getByLabel('Small 25 × 25 mm').check();
  await page.getByLabel('A4 sheet').check();
  await shot('22-labels-small-sheet');

  // Print output at true size: 4 device px per CSS px keeps 25 mm modules crisp for the decoder
  const printCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 4, storageState: await ctx.storageState() });
  const pp = await printCtx.newPage();
  await pp.goto(`${BASE}/products/labels?ids=${ids}`);
  await pp.waitForLoadState('networkidle');
  await pp.getByLabel('Small 25 × 25 mm').check();
  await pp.emulateMedia({ media: 'print' });
  for (const p of [bySku('HNG-AUTO-35'), bySku('WALL-CLK-12')]) {
    const svg = pp.locator(`.print-only svg[data-qr="${codeOf(p)}"]`).first();
    const box = await svg.boundingBox();
    // 17.5 mm at 96 dpi = 66 CSS px
    check(box && Math.abs(box.width - 66.1) < 1.5, `Small label QR prints at 17.5 mm (${box?.width.toFixed(1)} px)`);
    const got = await decodeElement(svg);
    check(got === codeOf(p), `Printed small QR for ${p.sku} decodes to "${got}"`);
  }
  await pp.screenshot({ path: join(OUT, '23-labels-print-roll.png'), fullPage: true });
  await pp.getByLabel('A4 sheet').check().catch(() => undefined);
  await pp.emulateMedia({ media: 'screen' });
  await pp.getByLabel('A4 sheet').check();
  await pp.getByLabel('Medium 50 × 25 mm').check();
  await pp.emulateMedia({ media: 'print' });
  await pp.screenshot({ path: join(OUT, '24-labels-print-sheet.png'), fullPage: true });
  const pdf = await pp.pdf({ preferCSSPageSize: true });
  check(pdf.length > 1000, `Sheet PDF renders (${pdf.length} bytes)`);
  await pp.emulateMedia({ media: 'screen' });
  await pp.getByLabel('Label printer').check();
  await pp.emulateMedia({ media: 'print' });
  const rollPdf = await pp.pdf({ preferCSSPageSize: true });
  const pages = (rollPdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;
  check(pages === 2, `Roll mode prints one label per page (${pages} pages for 2 labels)`);
  await printCtx.close();
});

await step('product-actions', async () => {
  await page.goto(`${BASE}/products`);
  await settle();
  await page.getByLabel('Select Auto Hinge 35mm').check();
  await page.getByLabel('Select Wooden Wall Clock 12in').check();
  await shot('25-products-bulk-select', false);
});

await browser.close();
console.log('\nHTTP errors seen by the browser:');
for (const e of httpErrors) console.log('  ', e);
console.log(`\n${ok.length} checks passed`);
for (const m of ok) console.log('  ok', m);
if (problems.length) {
  console.log(`\n${problems.length} problems`);
  for (const p of problems) console.log('  ', p);
  process.exitCode = 1;
}
