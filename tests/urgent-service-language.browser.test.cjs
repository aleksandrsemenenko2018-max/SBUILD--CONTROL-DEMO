const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('urgent service request validation translates while preserving the worker draft', async () => {
  const browser = await launchBrowser();
  const flow = await openPage(browser, () => undefined);
  try {
    const { page } = flow;
    const url = siteOrigin + '/urgent-language-test.html';
    await page.route(url, route => route.fulfill({contentType:'text/html; charset=utf-8',body:`
      <!doctype html><div id="urgent"></div><script type="module">
      import {mountAppLanguage} from '/modules/app-language.js';
      import {mountUrgentServiceRequest} from '/modules/urgent-service-requests.js';
      window.language=mountAppLanguage();
      window.calls=0;
      const ctrl=mountUrgentServiceRequest({sb:{rpc(){window.calls++;}},panel:document.querySelector('#urgent'),
        getState:()=>({user:{id:'worker'},profile:{active:true,role:'worker'},projects:[{id:'project-a'}]})});
      ctrl.setScope({actor:'worker',projectId:'project-a'});
      </script>`}));
    await page.goto(url);
    await page.getByLabel('Назва термінового звернення').fill('Дефект QA');
    await page.getByLabel('Опис проблеми').fill(' ');
    await page.getByRole('button',{name:'Надіслати термінове звернення'}).click();
    await page.getByText('Вкажіть назву від 3 до 150 символів і опис проблеми.',{exact:true}).waitFor();
    await page.evaluate(()=>window.language.setLanguage('en'));
    await page.getByText('Enter a title of 3 to 150 characters and describe the issue.',{exact:true}).waitFor();
    assert.equal(await page.getByLabel('Urgent request title').inputValue(),'Дефект QA');
    assert.equal(await page.evaluate(()=>window.calls),0);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});
