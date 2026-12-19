const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('customer request states and staff inbox actions repaint without changing client draft or stored content', async () => {
  const browser=await launchBrowser();
  const flow=await openPage(browser,()=>{throw Error('No live server request expected');});
  try {
    const {page}=flow;
    await flow.context.route(siteOrigin+'/fixture.html', route=>route.fulfill({
      contentType:'text/html; charset=utf-8',
      body:'<!doctype html><details id="client"><summary>QA</summary><form><input name="subject"><textarea name="body"></textarea><button>QA</button></form><p role="status"></p><ol></ol></details><details id="staff"><summary data-i18n="customerRequestUi.inbox">Заявки замовників</summary><p role="status"></p><ol></ol></details>'
    }));
    await page.goto(siteOrigin+'/fixture.html');
    await page.evaluate(async()=>{
      const {mountAppLanguage}=await import('/modules/app-language.js');
      const {mountCustomerRequests}=await import('/modules/customer-requests.js');
      window.language=mountAppLanguage();
      window.calls=[];
      let rows=[];
      const db={from(){return {select(){return this;},eq(){return this;},order(){return this;},async limit(){return {data:rows};}};},
        async rpc(name,args){
          window.calls.push([name,args]);
          if(name==='sbuild_submit_customer_request'){
            rows=[{id:args.p_id,subject:args.p_subject,body:args.p_body,submitted_at:'2026-12-01T12:00:00Z',status:'received'}];
            return {data:args.p_id};
          }
          if(name==='sbuild_acknowledge_customer_request'){rows[0].status='acknowledged';return {data:args.p_request_id};}
          return {data:null};
        }};
      const client=document.querySelector('#client'),staff=document.querySelector('#staff');
      mountCustomerRequests(db,client,()=>({actor:'qa-client',project:'qa'})).sync();
      mountCustomerRequests(db,staff,()=>({actor:'qa-staff',project:'qa'}),true).sync();
      client.open=true;
    });
    const client=page.locator('#client'),staff=page.locator('#staff');
    await client.getByRole('status').filter({hasText:'Заявок поки немає.'}).waitFor();
    await client.locator('[name=subject]').fill('Тема клієнта QA');
    await client.locator('[name=body]').fill('Точний текст QA');
    await page.evaluate(()=>window.language.setLanguage('en'));
    assert.equal(await client.getByRole('status').textContent(),'No requests yet.');
    await page.evaluate(()=>window.language.setLanguage('ru'));
    assert.equal(await client.getByRole('status').textContent(),'Заявок пока нет.');
    assert.equal(await client.locator('[name=subject]').inputValue(),'Тема клієнта QA');
    assert.equal(await client.locator('[name=body]').inputValue(),'Точний текст QA');
    assert.deepEqual(await page.evaluate(()=>window.calls),[]);
    await client.getByRole('button').click();
    await client.getByRole('status').filter({hasText:'Сохранено.'}).waitFor();
    await page.evaluate(()=>window.language.setLanguage('en'));
    await staff.locator('summary').click();
    await staff.getByRole('button',{name:'Take up for review'}).click();
    await staff.getByText('Under review · 2026-12-01',{exact:true}).waitFor();
    assert.equal(await staff.getByRole('status').textContent(),'Saved.');
    assert.match(await staff.textContent(),/Тема клієнта QA.*Точний текст QA/);
    await page.evaluate(()=>window.language.setLanguage('uk'));
    assert.equal(await staff.locator('summary').textContent(),'Заявки замовників');
    assert.match(await staff.textContent(),/Взято до розгляду · 2026-12-01/);
    const calls=await page.evaluate(()=>window.calls);
    assert.equal(calls.length,2);
    assert.equal(calls[0][0],'sbuild_submit_customer_request');
    assert.equal(calls[0][1].p_subject,'Тема клієнта QA');
    assert.equal(calls[0][1].p_body,'Точний текст QA');
    assert.deepEqual(calls[1],['sbuild_acknowledge_customer_request',{p_request_id:calls[0][1].p_id}]);
    flow.assertClean();
  } finally {await flow.context.close();await browser.close();}
});
