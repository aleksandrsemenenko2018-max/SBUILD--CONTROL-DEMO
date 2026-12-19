const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('installation offers a native prompt once and falls back to manual instructions', async () => {
  const browser = await launchBrowser();
  const flow = await openPage(browser, () => undefined);
  try {
    const { page } = flow;
    const url = siteOrigin + '/install-test.html';
    await page.route(url, route => route.fulfill({
      contentType:'text/html; charset=utf-8',
      body:`<!doctype html><details data-pwa-install hidden>
        <summary>На головний екран</summary>
        <button data-pwa-install-button hidden>Встановити</button>
        <p data-pwa-install-help>Додати через меню браузера</p>
        </details><script type="module" src="/modules/pwa.js"></script>`,
    }));
    await page.goto(url);
    await page.getByText('На головний екран', {exact:true}).click();
    await page.getByText('Додати через меню браузера').waitFor();
    assert.equal(await page.evaluate(() => {
      const event = new Event('beforeinstallprompt',{cancelable:true});
      event.prompt = () => { window.prompts = (window.prompts || 0) + 1; return Promise.resolve({outcome:'dismissed'}); };
      return window.dispatchEvent(event);
    }),false);
    await page.getByRole('button',{name:'Встановити'}).click();
    await page.getByText('Додати через меню браузера').waitFor();
    assert.equal(await page.evaluate(() => window.prompts),1);
    await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
    await page.getByText('На головний екран', {exact:true}).waitFor({state:'hidden'});
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});
