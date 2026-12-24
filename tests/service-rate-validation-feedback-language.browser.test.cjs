const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('service rate invalid amounts and retry feedback follow language without changing the request', async () => {
  const browser = await launchBrowser();
  const flow = await openPage(browser, () => undefined);
  try {
    const { page } = flow;
    const url = siteOrigin + '/service-rate-validation-test.html';
    await page.route(url, route => route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: `<!doctype html><details hidden></details><script type="module">
        import {mountAppLanguage} from '/modules/app-language.js';
        import {mountServiceVisitRates} from '/modules/service-visit-rates.js';
        window.locale=mountAppLanguage();
        const panel=document.querySelector('details');
        window.calls=[];
        const db={from:()=>({select(){return this;},eq(){return this;},order(){return {data:[]};}}),
          rpc(name,payload){window.calls.push({name,payload});return Promise.resolve({error:{message:'synthetic failure'}});}};
        await mountServiceVisitRates({sb:db,panel}).setScope({actor:'test',profile:{active:true,role:'owner'},projectId:'test',enabled:true});
        </script>`,
    }));
    await page.goto(url);
    await page.getByText('Тарифи та кошториси виїздів',{exact:true}).click();
    const form=page.locator('[data-service-rate-form]');
    await form.locator('select[name=currency]').selectOption('UAH');
    await form.locator('input[name=worker]').fill('-1');
    await form.locator('input[name=client]').fill('450.25');
    const status=page.locator('[role=status]');
    await form.locator('button[type=submit]').click();
    await page.waitForFunction(()=>document.querySelector('[role=status]').textContent==='Вкажіть валюту та суми без від’ємних значень, до двох знаків після коми.');
    await page.evaluate(()=>window.locale.setLanguage('en'));
    assert.equal(await status.textContent(),'Enter a currency and non-negative amounts with up to two decimal places.');
    assert.equal(await form.locator('input[name=worker]').inputValue(),'-1');
    assert.equal(await page.evaluate(()=>window.calls.length),0);
    await form.locator('input[name=worker]').fill('275.50');
    await form.locator('button[type=submit]').click();
    await page.waitForFunction(()=>document.querySelector('[role=status]').textContent==='Changes were not confirmed. Retry with the same values.');
    await page.evaluate(()=>window.locale.setLanguage('ru'));
    assert.equal(await status.textContent(),'Изменения не подтверждены. Повторите те же данные.');
    assert.equal(await form.locator('input[name=client]').inputValue(),'450.25');
    await form.locator('button[type=submit]').click();
    await page.waitForFunction(()=>window.calls.length===2);
    const calls=await page.evaluate(()=>window.calls);
    assert.deepEqual(calls[0],calls[1]);
    assert.equal(calls[0].name,'sbuild_record_service_rate_version');
    flow.assertClean();
  } finally { await flow.context.close(); await browser.close(); }
});
