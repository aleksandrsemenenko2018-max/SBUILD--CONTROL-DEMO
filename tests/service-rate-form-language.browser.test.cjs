const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('service-rate entry labels switch language without changing typed amounts', async () => {
  const browser = await launchBrowser();
  const flow = await openPage(browser, () => undefined);
  try {
    const { page } = flow;
    const url = siteOrigin + '/service-rate-language-test.html';
    await page.route(url, route => route.fulfill({
      contentType:'text/html; charset=utf-8',
      body:`<!doctype html><html lang="uk"><details hidden></details><script type="module">
        import {mountAppLanguage} from '/modules/app-language.js';
        import {mountServiceVisitRates} from '/modules/service-visit-rates.js';
        window.locale=mountAppLanguage();
        const panel=document.querySelector('details');
        const db={from:()=>({select(){return this;},eq(){return this;},order(){return {data:[]};}})};
        await mountServiceVisitRates({sb:db,panel}).setScope({actor:'test',profile:{active:true,role:'owner'},projectId:'test',enabled:true});
        </script>`,
    }));
    await page.goto(url);
    await page.getByText('Тарифи та кошториси виїздів',{exact:true}).click();
    await page.getByLabel('Сума працівнику',{exact:true}).fill('275,50');
    await page.evaluate(() => window.locale.setLanguage('en'));
    assert.equal(await page.getByLabel('Worker amount',{exact:true}).inputValue(),'275,50');
    assert.equal(await page.getByRole('option',{name:'Choose a currency'}).count(),1);
    await page.getByRole('button',{name:'Save rate version'}).waitFor();
    await page.evaluate(() => window.locale.setLanguage('ru'));
    assert.equal(await page.getByLabel('Сумма работнику',{exact:true}).inputValue(),'275,50');
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});
