// End-to-end smoke run + screenshots against a running owner-web (:3000) and API (:4000).
// Usage: node scripts/screenshots.mjs   (creates real records in the demo tenant: dev data only)
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = process.env.WEB_URL ?? 'http://localhost:3000';
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'screenshots');
mkdirSync(OUT, { recursive: true });
const only = process.argv[2]; // optional: run a single step by name

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const problems = [];
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
page.on('console', (m) => m.type() === 'error' && problems.push(`console: ${m.text()}`));

const shot = async (name, full = true) => {
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(OUT, `${name}.png`), fullPage: full });
  console.log('shot', name);
};
const settle = () => page.waitForLoadState('networkidle').catch(() => undefined);
const step = async (name, fn) => {
  if (only && only !== name && name !== 'login') return;
  try { await fn(); } catch (e) { problems.push(`step ${name}: ${e.message.split('\n')[0]}`); await shot(`ERROR-${name}`); }
};

let customerId = process.env.CUSTOMER_ID;
let invoiceUrl;

await step('login', async () => {
  await page.goto(`${BASE}/login`);
  await shot('00-login', false);
  await page.fill('#email', 'demo-owner@wholesaleos.local');
  await page.fill('#password', 'demo-password-123');
  await page.click('button[type=submit]');
  await page.waitForURL('**/dashboard');
  await settle();
});

await step('customer', async () => {
  await page.goto(`${BASE}/customers?new=1`);
  await settle();
  const stamp = Date.now().toString().slice(-5);
  await page.fill('#c-name', `Verma Hardware Mart ${stamp}`);
  await page.fill('#c-phone', '9811012345');
  await page.fill('#c-terms', '15');
  await page.fill('#c-line1', '12 Chawri Bazar');
  await page.fill('#c-city', 'Delhi');
  await page.fill('#c-state', 'Delhi');
  await page.fill('#c-statecode', '07');
  await shot('01-new-customer-dialog', false);
  await page.getByRole('button', { name: 'Create customer' }).click();
  await page.waitForURL(/\/customers\/[0-9a-f-]{36}/);
  customerId = page.url().split('/customers/')[1].split('?')[0];
  await settle();
});

await step('bill', async () => {
  await page.goto(`${BASE}/invoices/new?customerId=${customerId}`);
  await settle();
  await page.waitForFunction(() => document.querySelector('#inv-customer')?.value?.length > 0);
  const products = page.getByPlaceholder('Name, SKU or scan barcode');
  await products.first().click();
  await products.first().fill('Hinge');
  await page.getByRole('option', { name: /Hinge/ }).first().waitFor();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Quantity line 1');
  await page.getByLabel('Quantity line 1').fill('10');
  await page.keyboard.press('Enter'); // adds a row
  await products.nth(1).fill('Handle');
  await page.getByRole('option', { name: /Handle/ }).first().waitFor();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Quantity line 2');
  await page.getByLabel('Quantity line 2').fill('24');
  await settle();
  await shot('02-new-bill-filled');
  await page.getByRole('button', { name: 'Save & post' }).click();
  await page.waitForURL(/\/invoices\/[0-9a-f-]{36}/);
  invoiceUrl = page.url();
  await settle();
  await shot('03-invoice-posted');
  await page.emulateMedia({ media: 'print' });
  await shot('04-invoice-print');
  await page.emulateMedia({ media: 'screen' });
});

await step('cash', async () => {
  await page.goto(`${BASE}/payments/new?customerId=${customerId}`);
  await settle();
  await page.fill('#p-amount', '300');
  await settle();
  await shot('05-record-payment-cash', false);
  await page.getByRole('button', { name: /Save payment/ }).click();
  await page.getByText('Payment recorded').waitFor();
  await settle();
  await shot('06-receipt-cash', false);
});

await step('cheque', async () => {
  await page.goto(`${BASE}/payments/new?customerId=${customerId}`);
  await settle();
  await page.fill('#p-amount', '200');
  await page.getByRole('radio', { name: 'Cheque' }).click();
  await page.fill('#p-chq', '004512');
  await page.fill('#p-bank', 'HDFC Bank');
  const future = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
  await page.fill('#p-chqdate', future);
  await shot('07-record-payment-cheque', false);
  await page.getByRole('button', { name: /Save payment/ }).click();
  await page.getByText('Payment recorded').waitFor();
  await settle();
  await shot('08-receipt-cheque', false);
});

await step('cheques', async () => {
  await page.goto(`${BASE}/payments/cheques`);
  await settle();
  await shot('09-cheques-in-hand');
  const row = page.getByRole('row').filter({ hasText: '004512' }).first();
  await row.getByRole('button', { name: 'Deposit' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Mark cheque deposited' }).click();
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  await settle();
  await shot('10-cheque-deposited');
  await row.getByRole('button', { name: 'Mark cleared' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Mark cheque cleared' }).click();
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  await settle();
  await shot('11-cheque-cleared');
});

await step('ledger', async () => {
  await page.goto(`${BASE}/customers/${customerId}?tab=ledger`);
  await settle();
  await shot('12-customer-ledger');
  await page.emulateMedia({ media: 'print' });
  await shot('13-ledger-print');
  await page.emulateMedia({ media: 'screen' });
  await page.goto(`${BASE}/customers/${customerId}?tab=outstanding`);
  await settle();
  await shot('14-customer-outstanding');
});

for (const [name, path] of [
  ['15-dashboard', '/dashboard'],
  ['16-customers', '/customers'],
  ['17-invoices', '/invoices'],
  ['18-payments', '/payments'],
  ['19-outstanding-report', '/reports/outstanding'],
  ['20-products', '/products'],
  ['21-stock', '/stock'],
]) {
  await step(name, async () => {
    await page.goto(`${BASE}${path}`);
    await settle();
    await shot(name);
  });
}

await step('product-detail', async () => {
  await page.goto(`${BASE}/products`);
  await settle();
  await page.getByRole('row').nth(1).click();
  await page.waitForURL(/\/products\/[0-9a-f-]{36}/);
  await settle();
  await shot('22-product-detail');
});

await browser.close();
console.log(JSON.stringify({ customerId, invoiceUrl, problems }, null, 2));
