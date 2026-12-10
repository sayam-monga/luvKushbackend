// Visual check of the browser (react-native-web) build at phone size. Usage:
//   pnpm web            (in another terminal; serves http://localhost:8082)
//   node scripts/screenshots.mjs [outDir] [round]
// Logs in as the demo owner and saves screenshots of the key screens.
const { chromium } = await import(process.env.PLAYWRIGHT_PATH ?? 'playwright');
import path from 'node:path';
import fs from 'node:fs';

const BASE = process.env.APP_URL ?? 'http://localhost:8082';
const out = path.resolve(process.argv[2] ?? 'screenshots');
const round = process.argv[3] ?? 'r1';
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
// The API only allows the Next.js origin (CORS_ORIGINS defaults to :3000). Native apps are unaffected; for the
// browser preview we add CORS headers on the way back instead of touching the API.
await ctx.route('**/api/v1/**', async (route) => {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
  const res = await route.fetch();
  await route.fulfill({ response: res, headers: { ...res.headers(), ...cors } });
});
const page = await ctx.newPage();
// Reloading the SPA redeems the refresh token each time and the API allows 10 auth calls a minute, so pace reloads.
const go = async (url, opts) => { await new Promise((r) => setTimeout(r, 6500)); return page.goto(url, opts); };
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

const shot = async (name) => {
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(out, `${round}-${name}.png`) });
  console.log('saved', name);
};
const tap = async (text, opts = {}) => { await page.getByText(text, { exact: opts.exact ?? true }).first().click(); };

await go(BASE, { waitUntil: 'networkidle' });
await shot('01-login');
await page.getByLabel('Email').fill('demo-owner@wholesaleos.local');
await page.getByLabel('Password').fill('demo-password-123');
await page.getByRole('button', { name: 'Sign in' }).click();
await page.getByText('Recent bills').waitFor({ timeout: 20000 });
await shot('02-home');

// Customers list and the first customer's ledger
await page.getByRole('tab', { name: /Customers/ }).click();
await page.waitForTimeout(1200);
await shot('03-customers');
const firstCustomer = page.locator('[role=button]').filter({ hasText: /Owes|Advance|Nothing due/ }).first();
await firstCustomer.click();
await page.getByText('New bill').first().waitFor();
await shot('04-customer-ledger');
const customerUrl = page.url();

// New bill with an item
await page.getByRole('button', { name: 'New bill' }).first().click();
await page.getByText('Add item').first().waitFor();
await page.getByRole('button', { name: 'Add item' }).click();
await page.waitForTimeout(1200);
await shot('05-product-picker');
await page.locator('[role=button]').filter({ hasText: /\/ / }).first().click();
await page.waitForTimeout(1500);
await shot('06-new-bill');
await go(customerUrl);

// Record payment
await page.getByRole('button', { name: 'Record payment' }).first().click();
await page.getByLabel('Amount received').fill('1500');
await page.waitForTimeout(1200);
await shot('07-record-payment');
await page.getByRole('radio', { name: 'Cheque' }).click();
await shot('07b-record-payment-cheque');

await go(BASE + '/payments/cheques');
await page.waitForTimeout(1500);
await shot('08-cheques');

await go(BASE + '/stock');
await page.waitForTimeout(1500);
await shot('09-stock');

await go(BASE + '/bills');
await page.waitForTimeout(1500);
await shot('10-bills');
await go(BASE + '/more');
await page.waitForTimeout(800);
await shot('11-more');

// Orders: list, new order with an item, detail of the first order, notifications
await go(BASE + '/orders');
await page.waitForTimeout(1500);
await shot('12-orders');
await go(BASE + '/orders/new');
await page.getByRole('button', { name: 'Choose customer' }).click();
await page.waitForTimeout(1200);
await page.locator('[role=button]').filter({ hasText: /C0000/ }).first().click();
await page.getByRole('button', { name: 'Add item' }).click();
await page.waitForTimeout(1200);
await page.locator('[role=button]').filter({ hasText: /\/ / }).first().click();
await page.waitForTimeout(800);
await shot('13-new-order');
await go(BASE + '/orders');
await page.waitForTimeout(1200);
const firstOrder = page.locator('[role=button]').filter({ hasText: /ORD|Waiting|Ready|packed/ }).first();
if (await firstOrder.count()) { await firstOrder.click(); await page.waitForTimeout(1500); await shot('14-order-detail'); }
await go(BASE + '/notifications');
await page.waitForTimeout(1200);
await shot('15-notifications');

console.log(errors.length ? `ERRORS:\n${errors.join('\n')}` : 'no console errors');
await browser.close();
