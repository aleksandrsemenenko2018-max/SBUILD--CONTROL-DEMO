const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('a confirmed customer request never clears the next message being written', async () => {
  const browser = await launchBrowser();
  const flow = await openPage(browser, () => { throw Error('No live server request expected'); });
  try {
    const {page}=flow;
    await flow.context.route(siteOrigin+'/fixture.html', route=>route.fulfill({
      contentType:'text/html; charset=utf-8',
      body:'<!doctype html><details><summary>QA</summary><form><label>Тема<input name="subject"></label><label>Опис<textarea name="body"></textarea></label><button>Подати заявку</button></form><p role="status"></p><ol></ol></details>'
    }));
    await page.goto(siteOrigin+'/fixture.html');
    await page.evaluate(async()=>{
      const {mountCustomerRequests}=await import('/modules/customer-requests.js');
      const panel=document.querySelector('details');
      globalThis.calls=[];
      const db={
        from(){return {select(){return this},eq(){return this},order(){return this},async limit(){return {data:[]}}}},
        async rpc(name,args){
          globalThis.calls.push({name,args});
          return new Promise(resolve=>{globalThis.acknowledgeFirst=()=>resolve({data:args.p_id});});
        }
      };
      const requests=mountCustomerRequests(db,panel,()=>({actor:'synthetic-client',project:'synthetic-project'}));
      requests.sync(); panel.open=true;
    });
    await page.getByRole('status').filter({hasText:'Заявок поки немає.'}).waitFor();
    const subject=page.getByLabel('Тема'), description=page.getByLabel('Опис');
    await subject.fill('Перша синтетична заявка');
    await description.fill('Перший запис QA');
    await page.getByRole('button',{name:'Подати заявку'}).click();
    await page.waitForFunction(()=>typeof globalThis.acknowledgeFirst==='function');
    await subject.fill('Наступна чернетка');
    await description.fill('Новий текст QA');
    await page.getByRole('button',{name:'Подати заявку'}).click();
    await page.evaluate(()=>globalThis.acknowledgeFirst());
    await page.getByRole('status').filter({hasText:'Збережено.'}).waitFor();
    assert.equal(await subject.inputValue(),'Наступна чернетка');
    assert.equal(await description.inputValue(),'Новий текст QA');
    const calls=await page.evaluate(()=>globalThis.calls);
    assert.equal(calls.length,1);
    assert.equal(calls[0].args.p_subject,'Перша синтетична заявка');
    assert.equal(calls[0].args.p_body,'Перший запис QA');
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});
