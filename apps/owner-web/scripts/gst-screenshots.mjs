// Verifies the GST feature flag UI: GST off, then on, then leaves it OFF.
// Usage: node scripts/gst-screenshots.mjs   (creates bills in the demo tenant: dev data only)
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = process.env.WEB_URL ?? 'http://localhost:3000';
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'screenshots', 'gst');
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ headless: true });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const problems = [];
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
const settle = () => page.waitForLoadState('networkidle').catch(() => undefined);
const shot = async (name, full = true) => {
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(OUT, `${name}.png`), fullPage: full });
  console.log('shot', name);
};
const step = async (name, fn) => {
  try { await fn(); } catch (e) { problems.push(`${name}: ${e.message.split('\n')[0]}`); await shot(`ERROR-${name}`); }
};

async function setGst(on) {
  await page.goto(`${BASE}/settings`);
  await settle();
  const sw = page.getByRole('switch', { name: 'GST on bills' });
  if ((await sw.getAttribute('aria-checked')) !== String(on)) {
    await sw.click();
    await page.waitForFunction((v) => document.querySelector('[role=switch]')?.getAttribute('aria-checked') === v && !document.querySelector('[role=switch]')?.hasAttribute('disabled'), String(on));
    await settle();
  }
}

async function fillBill() {
  await page.goto(`${BASE}/invoices/new`);
  await settle();
  await page.fill('#inv-customer', 'Sharma');
  await page.getByRole('option', { name: /Sharma/ }).first().waitFor();
  await page.keyboard.press('Enter');
  const products = page.getByPlaceholder('Name, SKU or scan barcode');
  await products.first().waitFor();
  await page.waitForFunction(() => document.activeElement?.getAttribute('placeholder') === 'Name, SKU or scan barcode');
  await products.first().fill('Hinge');
  await page.getByRole('option', { name: /Hinge/ }).first().waitFor();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Quantity line 1');
  await page.getByLabel('Quantity line 1').fill('4');
  await page.keyboard.press('Enter');
  await products.nth(1).fill('Clock');
  await page.getByRole('option', { name: /Clock/ }).first().waitFor();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Quantity line 2');
  await page.getByLabel('Quantity line 2').fill('2');
  await page.getByLabel('Discount percent line 2').fill('5');
  await settle();
}

async function postBill(prefix) {
  await page.getByRole('button', { name: 'Save & post' }).click();
  await page.waitForURL(/\/invoices\/[0-9a-f-]{36}/);
  await settle();
  await shot(`${prefix}-invoice`);
  await page.emulateMedia({ media: 'print' });
  await shot(`${prefix}-invoice-print`);
  await page.emulateMedia({ media: 'screen' });
  return page.url();
}

// Login
await page.goto(`${BASE}/login`);
await page.fill('#email', 'demo-owner@wholesaleos.local');
await page.fill('#password', 'demo-password-123');
await page.click('button[type=submit]');
await page.waitForURL('**/dashboard');

let oldTaxInvoice;
await step('find-old-gst-invoice', async () => {
  // A bill posted earlier while tax applied: must keep its GST breakdown with the flag off
  await page.goto(`${BASE}/invoices`);
  await settle();
  await page.getByRole('row').filter({ hasText: 'INV/2026-27/00001' }).click();
  await page.waitForURL(/\/invoices\/[0-9a-f-]{36}/);
  oldTaxInvoice = page.url();
});

await step('off', async () => {
  await setGst(false);
  await shot('01-settings-off', false);
  await fillBill();
  await shot('02-off-new-bill');
  await postBill('03-off');
  await page.goto(`${BASE}/products/new`);
  await settle();
  await shot('04-off-product-form');
  await page.goto(`${BASE}/customers?new=1`);
  await settle();
  await shot('05-off-customer-form', false);
  await page.goto(`${BASE}/products`);
  await settle();
  await shot('06-off-products');
  if (oldTaxInvoice) {
    await page.goto(oldTaxInvoice);
    await settle();
    await shot('07-off-old-gst-invoice');
  }
});

await step('on', async () => {
  await setGst(true);
  await shot('08-settings-on', false);
  await fillBill();
  await shot('09-on-new-bill');
  await postBill('10-on');
});

await step('reset-off', async () => {
  await setGst(false);
  await shot('11-settings-off-final', false);
});

await browser.close();
console.log(JSON.stringify({ problems }, null, 2));
