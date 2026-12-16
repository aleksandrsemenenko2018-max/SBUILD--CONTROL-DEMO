const assert=require('node:assert/strict');
const {test}=require('node:test');
const {launchBrowser,openPage,siteOrigin}=require('./browser-fixture.cjs');

test('owner publication does not report a duplicate when the server gives no confirmation',async()=>{
 const browser=await launchBrowser();
 const flow=await openPage(browser,()=>{throw Error('No live requests expected');});
 try{
  const {page}=flow;
  await flow.context.route(siteOrigin+'/fixture.html',route=>route.fulfill({
   contentType:'text/html; charset=utf-8',
   body:'<!doctype html><section><button data-publication-load>Load</button><select></select><input data-publication-work-type><div data-publication-charges></div><details data-publication-receipts><summary>Docs</summary><p data-receipt-status></p><div data-receipt-rows></div></details><button data-publication-submit>Publish</button><p data-publication-status role="status"></p></section>'
  }));
  await page.goto(siteOrigin+'/fixture.html');
  await page.evaluate(async()=>{
   const {mountOperationPublication}=await import('/modules/client-operation-publication-ui.js');
   globalThis.writes=[];globalThis.refreshes=0;globalThis.result=null;
   mountOperationPublication({root:document.querySelector('section'),
    db:{async rpc(name,args){
     if(name==='sbuild_client_operations_for_review')return {data:[{operation_id:'synthetic-operation',description:'QA operation',reviewed_at:'confirmed'}]};
     if(name!=='sbuild_publish_client_operation')throw Error('Unexpected RPC');
     writes.push(args);return {data:globalThis.result};
    }},
    getContext:()=>({project:'synthetic-project',start:'2026-11-23',end:'2026-11-29'}),
    readCharges:async()=>[],download:()=>{throw Error('No documents selected');},refreshReport:async()=>{globalThis.refreshes++;}
   });
  });
  await page.getByRole('button',{name:'Load'}).click();
  await page.locator('select').selectOption('synthetic-operation');
  await page.getByRole('button',{name:'Publish'}).click();
  const status=page.getByRole('status');
  assert.match(await status.textContent(),/не підтвердив публікацію/);
  assert.doesNotMatch(await status.textContent(),/вже опубліковано/);
  assert.equal(await page.locator('select').inputValue(),'synthetic-operation');
  await page.evaluate(()=>{globalThis.result=false;});
  await page.getByRole('button',{name:'Publish'}).click();
  assert.match(await status.textContent(),/вже опубліковано/);
  assert.equal(await page.evaluate(()=>globalThis.refreshes),0);
  const writes=await page.evaluate(()=>globalThis.writes);
  assert.equal(writes.length,2);
  assert.deepEqual(writes[0],writes[1]);
  flow.assertClean();
 }finally{
  await flow.context.close();
  await browser.close();
 }
});
