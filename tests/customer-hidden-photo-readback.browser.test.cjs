const assert=require('node:assert/strict');
const {test}=require('node:test');
const {launchBrowser,openPage,siteOrigin}=require('./browser-fixture.cjs');

test('hidden photo revocation reports success only after checking customer-specific access',async()=>{
  const browser=await launchBrowser();
  const flow=await openPage(browser,()=>{throw Error('No real backend requests expected');});
  try {
    const {page}=flow;
    await page.route(siteOrigin+'/qa-photo-access.html',route=>route.fulfill({
      contentType:'text/html; charset=utf-8',body:`<!doctype html><details><summary>QA</summary>
        <form hidden><select name="customer"></select><input type="checkbox" name="confirm">
        <button type="button" data-preview-copy>Preview</button><button value="revoke">Відкликати</button></form>
        <img hidden><p role="status"></p></details>`
    }));
    await page.goto(siteOrigin+'/qa-photo-access.html');
    await page.evaluate(async()=>{
      const {mountCustomerHiddenPhotoShare}=await import('/modules/customer-hidden-archive.js');
      const panel=document.querySelector('details');
      let attempts=0;
      globalThis.calls=[];
      const db={async rpc(name,params){
        globalThis.calls.push([name,params]);
        if(name==='sbuild_revoke_customer_hidden_work_photo'){attempts++;return {data:null,error:null};}
        if(name==='sbuild_customer_hidden_work_candidates')return {data:[
          {customer_id:'customer-a',name:'Перший замовник',share_state:attempts<2?'shared':'revoked'},
          {customer_id:'customer-b',name:'Другий замовник',share_state:'shared'},
        ]};
        throw Error('Unexpected request');
      }};
      mountCustomerHiddenPhotoShare({db,panel,getScope:()=>({actor:'synthetic-owner',photoId:'synthetic-photo'})});
      panel.open=true;
    });
    const revoke=page.getByRole('button',{name:'Відкликати'}), status=page.getByRole('status');
    await revoke.click();
    await page.waitForFunction(()=>document.querySelector('[role=status]').textContent.length>0);
    assert.match(await status.textContent(),/Зміну доступу не підтверджено/);
    await revoke.click();
    await status.filter({hasText:'Доступ відкликано.'}).waitFor();
    assert.equal(await page.locator('option[value=customer-a]').textContent(),'Перший замовник · доступ відкликано');
    assert.equal(await page.locator('option[value=customer-b]').textContent(),'Другий замовник · доступ відкрито');
    const calls=await page.evaluate(()=>globalThis.calls);
    assert.deepEqual(calls.map(([name])=>name),[
      'sbuild_customer_hidden_work_candidates','sbuild_revoke_customer_hidden_work_photo',
      'sbuild_customer_hidden_work_candidates','sbuild_revoke_customer_hidden_work_photo',
      'sbuild_customer_hidden_work_candidates',
    ]);
    assert.ok(calls.filter(([name])=>name.includes('revoke')).every(([,params])=>params.p_customer_id==='customer-a'));
    flow.assertClean();
  } finally {await flow.context.close(); await browser.close();}
});
