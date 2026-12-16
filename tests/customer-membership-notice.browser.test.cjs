const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('a stalled customer project feed can be refreshed without claiming the cabinet is empty', async () => {
  const browser = await launchBrowser();
  const flow = await openPage(browser, () => undefined);
  try {
    const { page } = flow;
    const url = siteOrigin + '/customer-membership-test.html';
    await page.route(url, route => route.fulfill({
      contentType:'text/html; charset=utf-8',
      body:`<!doctype html><html lang="uk"><section>
        <select></select><button data-customer-refresh>Оновити</button><p role="status"></p>
        <div data-customer-reports></div><details data-customer-archive><div data-archive-photos></div></details>
        <details data-customer-requests hidden><form><input name="subject"><textarea name="body"></textarea>
        <button type="submit">Подати</button></form><p role="status"></p><ol></ol></details>
        </section><script type="module">
        import {mountCustomerCabinet} from '/modules/customer-cabinet.js';
        window.down=true;
        const db={rpc: name => name==='sbuild_customer_visible_projects' && window.down
          ? new Promise(resolve => {window.releaseStaleMembership=resolve;}) : Promise.resolve({data:[]})};
        await mountCustomerCabinet({db,panel:document.querySelector('section'),getActor:()=> 'synthetic-client',membershipTimeoutMs:50}).open();
        </script>`,
    }));
    await page.goto(url);
    const notice=page.getByText('Не вдалося перевірити частину об’єктів. Спробуйте оновити.', {exact:true});
    const empty=page.getByText('Немає доступних об’єктів.',{exact:true});
    await notice.waitFor();
    assert.equal(await empty.count(),0);
    await page.evaluate(() => {window.down=false;});
    await page.getByRole('button',{name:'Оновити'}).click();
    await empty.waitFor();
    assert.equal(await notice.count(),0);
    await page.evaluate(async () => {
      window.releaseStaleMembership({data:[{project_id:'other',name:'Запізнілий об’єкт'}]});
      await new Promise(requestAnimationFrame);
    });
    assert.equal(await page.getByText('Запізнілий об’єкт').count(),0);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});
