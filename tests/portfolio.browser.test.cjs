const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('portfolio keeps original bytes and rejects a disguised file locally', async () => {
  const browser = await launchBrowser();
  const flow = await openPage(browser, () => undefined, { acceptDownloads: true });
  try {
    const { page } = flow;
    await page.goto(siteOrigin + '/portfolio.html');
    const input = page.locator('[name=photos]');
    await input.setInputFiles({ name: 'test.png', mimeType: 'image/png', buffer: Buffer.from('<svg/>') });
    await page.getByRole('status').getByText(/лише фактичні/).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Завантажити портфоліо' }).isDisabled(), true);

    const bytes = Buffer.from(await readFile(require('node:path').join(__dirname, 'fixtures/synthetic-receipt.png.b64'), 'utf8'), 'base64');
    await input.setInputFiles({ name: 'work<&>.png', mimeType: 'image/png', buffer: bytes });
    await page.locator('[name=title]').fill('Об’єкт <script>');
    await page.locator('figure img').waitFor();
    const [file] = await Promise.all([
      page.waitForEvent('download'), page.getByRole('button', { name: 'Завантажити портфоліо' }).click(),
    ]);
    const html = await readFile(await file.path(), 'utf8');
    assert.match(html, /<meta charset="utf-8">/);
    assert.match(html, /Об’єкт &lt;script&gt;/);
    assert.match(html, /work&lt;&amp;&gt;\.png/);
    const embedded = /data:image\/png;base64,([A-Za-z0-9+/=]+)/.exec(html);
    assert.deepEqual(Buffer.from(embedded[1], 'base64'), bytes);
    assert.deepEqual(flow.seen, []);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});
