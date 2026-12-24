const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('reference current table scrolls by keyboard and retains figures when headings change language', async () => {
  const browser = await launchBrowser();
  const flow = await openPage(browser, () => undefined, {viewport:{width:420,height:780}});
  try {
    const { page } = flow;
    const url = siteOrigin + '/cable-reference-test.html';
    await page.route(url, route => route.fulfill({contentType:'text/html; charset=utf-8',body:`
      <!doctype html><div id="cable"></div><script type="module">
      import {mountAppLanguage} from '/modules/app-language.js';
      import {renderCableReference} from '/modules/cable-reference-table.js';
      window.language=mountAppLanguage();
      renderCableReference(document.querySelector('#cable'));
      </script>`}));
    await page.goto(url);
    await page.getByText('Кабелі: довідкові струми за способом прокладання',{exact:true}).click();
    const region=page.getByRole('region',{name:'Кабелі: довідкові струми за способом прокладання'});
    const counts=await region.locator('td').allTextContents();
    assert.equal(counts.length,12);
    await page.keyboard.press('Tab');
    assert.equal(await region.evaluate(view => view.ownerDocument.activeElement===view && view.scrollWidth>view.clientWidth),true);
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => document.querySelector('[role=region]').scrollLeft>0);
    await page.evaluate(() => window.language.setLanguage('en'));
    const translated=page.getByRole('region',{name:'Cables: reference currents by installation method'});
    await translated.getByRole('columnheader',{name:'Cross-section, mm²'}).waitFor();
    await page.getByText(/Reference table only; it does not select a cable/).waitFor();
    assert.deepEqual(await translated.locator('td').allTextContents(),counts);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});
