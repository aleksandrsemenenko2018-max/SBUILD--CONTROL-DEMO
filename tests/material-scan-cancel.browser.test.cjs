const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('clearing the material photo discards its delayed barcode result', async () => {
  const browser = await launchBrowser();
  const flow = await openPage(browser, ({ pathname }) => {
    if (pathname === '/auth/v1/user') return { status: 401, json: { message: 'No test session' } };
  });
  try {
    const { page } = flow;
    await page.addInitScript(() => {
      globalThis.createImageBitmap = async () => ({close() { globalThis.scanClosed = true; } });
      Object.defineProperty(globalThis, 'BarcodeDetector', { configurable: true, value: class {
        static async getSupportedFormats() { return ['ean_13']; }
        detect() { return new Promise(resolve => { globalThis.finishScan = () => resolve([{rawValue:'4820113531378'}]); }); }
      }});
    });
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    const scan = page.locator('[data-reference-scan]');
    const file = scan.locator('input[type=file]');
    await file.setInputFiles({name:'synthetic.png', mimeType:'image/png', buffer:Buffer.from('synthetic fixture')});
    await page.waitForFunction(() => typeof globalThis.finishScan === 'function');
    await file.setInputFiles([]);
    await page.evaluate(() => globalThis.finishScan());
    await page.waitForFunction(() => globalThis.scanClosed);
    assert.equal(await scan.getByRole('status', {includeHidden:true}).textContent(), '');
    assert.equal(await scan.locator('a').count(), 0);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});
