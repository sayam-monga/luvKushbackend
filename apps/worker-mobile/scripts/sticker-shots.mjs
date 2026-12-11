// Visual check of the box-sticker flows on the react-native-web build (NOT a device).
//   npx expo start --web --port 8083  (other terminal; API on :4000)
//   node scripts/sticker-shots.mjs [outDir] [round]
// Every run registers a brand-new throwaway business; the demo tenant is never touched.
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';

const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM ?? new URL('../../owner-web/package.json', import.meta.url).pathname)('playwright');
const BASE = process.env.APP_URL ?? 'http://localhost:8083';
const API = process.env.API_URL ?? 'http://localhost:4000/api/v1';
const out = path.resolve(process.argv[2] ?? 'screenshots');
const round = process.argv[3] ?? 's1';
fs.mkdirSync(out, { recursive: true });

const call = async (token, method, p, body, headers = {}) => {
  const r = await fetch(`${API}${p}`, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); return t ? JSON.parse(t) : null;
};
const stamp = Date.now().toString(36);
const OWNER = { email: `st-owner-${stamp}@wholesaleos.local`, password: 'sticker-owner-pass-1' };
const WORKER = { email: `st-worker-${stamp}@wholesaleos.local`, password: 'sticker-worker-pass-1' };
await call(null, 'POST', '/auth/register-tenant', { businessName: `Sticker Shots ${stamp}`, slug: `sticker-shots-${stamp}`, ownerName: 'Shots Owner', email: OWNER.email, password: OWNER.password });
const owner = (await call(null, 'POST', '/auth/login', OWNER)).accessToken;
const units = await call(owner, 'GET', '/units');
const pcs = units.find((u) => u.code === 'PCS'), box = units.find((u) => u.code === 'BOX');
const defs = [['HNG-AUTO-35', 'Auto Hinge 35mm', 50], ['HDL-SS-96', 'SS Cabinet Handle 96mm', 40], ['SLD-CH-450', 'Soft Close Channel 450mm', 10], ['KNB-BRS-32', 'Brass Knob 32mm', 25]];
for (const [sku, name, f] of defs) await call(owner, 'POST', '/products', { sku, name, baseUnitId: pcs.id, baseSellingPrice: '10', additionalUnits: [{ unitId: box.id, conversionFactor: String(f), sellingPrice: String(10 * f) }], barcodes: [`QR-${sku}`] });
await call(owner, 'POST', '/customers', { name: 'Sharma Hardware' });
await call(owner, 'POST', '/users', { name: 'Ravi Kumar', email: WORKER.email, password: WORKER.password, role: 'WAREHOUSE_WORKER' });
const products = (await call(owner, 'GET', '/products?pageSize=10')).items;
const P = Object.fromEntries(products.map((p) => [p.sku, p]));
const customer = (await call(owner, 'GET', '/customers?pageSize=1')).items[0];
const workerTok = (await call(null, 'POST', '/auth/login', WORKER)).accessToken;
const { codes } = await call(owner, 'POST', '/qr/batches', { count: 40 });
const bindAs = (tok, code, p, q) => call(tok, 'POST', `/qr/${code}/bind`, { productId: p.id, quantity: String(q), mode: 'RECEIVE' }, { 'idempotency-key': crypto.randomUUID() });
const mk = (lines, urgent = false) => call(owner, 'POST', '/orders', { customerId: customer.id, isUrgent: urgent, items: lines.map(([p, q]) => ({ productId: p.id, unitId: pcs.id, quantity: String(q) })) });
const H = P['HNG-AUTO-35'], D = P['HDL-SS-96'], S = P['SLD-CH-450'];
// codes[0..3] are for the receiving screenshots (blank); the rest are stocked through the API
const C = (i) => codes[i];
await bindAs(owner, C(10), H, 50); await bindAs(owner, C(11), H, 50); await bindAs(owner, C(12), H, 5); await bindAs(owner, C(13), H, 50);
await bindAs(owner, C(14), D, 40); await bindAs(owner, C(15), S, 10); await bindAs(owner, C(16), H, 3); await bindAs(owner, C(17), H, 50);
await call(owner, 'POST', `/qr/${C(16)}/void`, { reason: 'Test voided box' });

// Orders exist before the app opens: an order created while it is open raises the full-screen alert over everything
const order = await mk([[H, 15], [D, 10]], true);
const raceOrder = await mk([[H, 4]]);

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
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
const shot = async (name) => { await page.waitForTimeout(700); await page.screenshot({ path: path.join(out, `${round}-${name}.png`) }); console.log('saved', name); };
const btn = (name, exact = true) => page.getByRole('button', { name, exact }).first();
const scanCode = async (code) => { await page.getByLabel('Type code').fill(code); await btn('Add').click(); await page.waitForTimeout(900); };
page.setDefaultTimeout(15000);

try {
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.getByLabel('Email').fill(WORKER.email);
  await page.getByLabel('Password').fill(WORKER.password);
  await btn('Sign in').click();
  await page.getByRole('tab', { name: /Receive/ }).waitFor({ timeout: 20000 });

  // ───── receiving ─────
  await page.getByRole('tab', { name: /Receive/ }).click();
  await shot('01-receive-choose');
  await page.getByLabel('Search by name or SKU').fill('hinge');
  await page.waitForTimeout(1200);
  await page.getByRole('button', { name: /Auto Hinge/ }).first().click();
  await shot('02-receive-product');
  await btn('SCAN STICKER').click();
  await scanCode(C(0));
  await shot('03-receive-confirm-sheet');
  await btn(/^Confirm 50/, false).click(); await page.waitForTimeout(900);
  await shot('04-receive-box-received');
  await scanCode(C(1));
  await page.getByRole('textbox', { name: 'Quantity in box' }).fill('25');
  await shot('05-receive-part-box-adjust');
  await btn(/^Confirm 25/, false).click(); await page.waitForTimeout(900);
  await scanCode(C(0));
  await shot('06-receive-duplicate-sticker');
  await scanCode('WQ-NOPE-000');
  await shot('07-receive-unknown-sticker');
  await scanCode(C(10));
  await shot('08-receive-sticker-already-used');
  await btn('Done').click(); await page.waitForTimeout(500);
  await shot('09-receive-running-list');

  // ───── packing ─────
  await page.getByRole('tab', { name: /Orders/ }).click();
  await page.getByText(order.number).first().click();
  await btn('Start packing').click();
  await page.getByText('SCAN', { exact: true }).first().waitFor();
  await shot('10-pack-start');
  await btn('SCAN').click();
  await scanCode(C(10));
  await shot('11-pack-take-sheet');
  await btn('Fewer Take').click(); await page.waitForTimeout(200);
  await shot('12-pack-take-adjusted');
  await page.getByRole('textbox', { name: 'Take', exact: true }).fill('10');
  await btn(/^Confirm: take 10/, false).click(); await page.waitForTimeout(1000);
  await shot('13-pack-take-result');
  await scanCode(C(20));              // blank
  await shot('14-err-not-bound');
  await scanCode(C(16));              // voided
  await shot('15-err-void');
  await scanCode(C(15));              // slider channel box: product not on the order
  await shot('16-err-wrong-item');
  await scanCode('QR-HNG-AUTO-35');   // a product barcode is not a sticker: orders are only packed from scanned boxes
  await shot('17-err-barcode-not-sticker');
  // STICKER_SHORT: sheet open on the 5-piece box, then another phone takes 4 of it
  await scanCode(C(12));
  await shot('18-pack-take-small-box');
  await call(workerTok, 'POST', `/orders/${raceOrder.id}/start`, { takeover: false });
  await call(workerTok, 'POST', `/orders/${raceOrder.id}/scan`, { code: C(12), quantity: '4' });
  await btn(/^Confirm: take/, false).click(); await page.waitForTimeout(1000);
  await shot('19-err-sticker-short');
  // OVER_PICK: sheet open for 10 more handles, another phone packs 6 of them
  await scanCode(C(14));
  await call(workerTok, 'POST', `/orders/${order.id}/scan`, { code: C(14), quantity: '6' });
  await btn(/^Confirm: take/, false).click(); await page.waitForTimeout(1000);
  await shot('20-err-over-pick');
  // EMPTY box: the last piece of C(12) goes to this order, then the empty box is scanned
  await call(workerTok, 'POST', `/orders/${order.id}/scan`, { code: C(12) });
  await scanCode(C(12));
  await shot('21-err-box-empty');
  // finish the hinge line from a second box, then scan it once more
  await scanCode(C(11));
  await shot('22-pack-second-box-sheet');
  await btn(/^Confirm: take/, false).click(); await page.waitForTimeout(1000);
  await shot('23-pack-line-complete-result');
  await scanCode(C(11));
  await shot('24-err-already-complete');
  await btn('Done').click(); await page.waitForTimeout(500);
  await shot('25-pack-lines');

  // undo from the line sheet
  await page.getByRole('button', { name: /^Auto Hinge 35mm, 15 of 15/ }).click();
  await page.waitForTimeout(500);
  await shot('26-line-sheet-picks');
  await page.getByRole('button', { name: /^Undo WQ-/ }).first().click(); await page.waitForTimeout(900);
  await shot('27-line-after-undo');
  await page.keyboard.press('Escape');
  await page.mouse.click(200, 60); await page.waitForTimeout(400);

  // quick scan: Account setting, then a scan takes what is needed without a sheet
  await btn('Leave packing').click(); await page.waitForTimeout(600);
  await page.getByRole('tab', { name: /Account/ }).click(); await page.waitForTimeout(500);
  await page.getByRole('switch', { name: 'Quick scan' }).click();
  await shot('28-account-quick-scan-on');
  await page.getByRole('tab', { name: /Orders/ }).click(); await page.waitForTimeout(500);
  await page.getByText(order.number).first().click();
  await btn('Continue packing').click();
  await page.getByText('SCAN', { exact: true }).first().waitFor();
  await btn('SCAN').click();
  await scanCode(C(13));
  await shot('29-quick-scan-result');
  await btn('Done').click(); await page.waitForTimeout(400);
  await page.getByRole('tab', { name: /Account/ }).isVisible().catch(() => {});

  // damaged sticker
  await btn('Leave packing').click(); await page.waitForTimeout(600);
  await page.getByRole('tab', { name: /Account/ }).click(); await page.waitForTimeout(500);
  await page.getByRole('switch', { name: 'Quick scan' }).click();
  await btn('Sticker damaged?').click(); await page.waitForTimeout(500);
  await shot('30-damaged-scan-old');
  await scanCode(C(17));
  await shot('31-damaged-scan-new');
  await scanCode(C(21));
  await shot('32-damaged-confirm');
  await btn('Replace sticker').click(); await page.waitForTimeout(1000);
  await shot('33-damaged-done');
  await btn('Done').click(); await page.waitForTimeout(400);
  await shot('34-account');
} catch (e) {
  await page.screenshot({ path: path.join(out, `${round}-FAIL.png`) });
  console.log('FAILED:', String(e.message).split('\n')[0], '\n', [...new Set(errors)].join('\n'));
  await browser.close(); process.exit(1);
}
console.log(errors.length ? `\nBrowser errors:\n${[...new Set(errors)].join('\n')}` : '\nNo browser errors');
await browser.close();
