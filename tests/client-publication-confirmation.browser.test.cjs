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

test('switching publication operation does not carry the previous operation’s classification, charges, or documents',async()=>{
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
   globalThis.writes=[];
   mountOperationPublication({root:document.querySelector('section'),
    db:{async rpc(name,args){
     if(name==='sbuild_client_operations_for_review')return {data:[
      {operation_id:'operation-a',description:'Операція A',reviewed_at:'confirmed'},
      {operation_id:'operation-b',description:'Операція B',reviewed_at:'confirmed'}]};
     if(name==='sbuild_client_operation_document_candidates')return {data:[{receipt_id:'doc-a',document_type:'receipt',receipt_date:'2026-11-25',storage_path:'synthetic-project/test.png'}]};
     if(!['sbuild_publish_client_operation','sbuild_publish_client_operation_v2'].includes(name))throw Error('Unexpected RPC');
     writes.push({name,args});return {data:true};
    }},
    getContext:()=>({project:'synthetic-project',start:'2026-11-23',end:'2026-11-29'}),
    readCharges:async()=>[{id:'charge-a',charge_date:'2026-11-25',description:'Доплата A'}],
    download:async()=>new Blob([Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC'),c=>c.charCodeAt(0))],{type:'image/png'}),refreshReport:async()=>{}
   });
  });
  await page.getByRole('button',{name:'Load'}).click();
  const operations=page.locator('select'), workType=page.locator('[data-publication-work-type]');
  const charge=page.getByRole('checkbox',{name:/Доплата A/});
  await operations.selectOption('operation-a');
  await workType.fill('Оздоблення A');
  await charge.check();
  const documents=page.locator('[data-publication-receipts]');
  await documents.locator('summary').click();
  await documents.getByRole('button',{name:/Переглянути чек/}).click();
  await documents.getByRole('checkbox',{name:/Погоджую/}).check();
  await documents.getByText('Зображення додано до PDF.').waitFor();
  await operations.selectOption('operation-b');
  await operations.selectOption('operation-a');
  await operations.selectOption('operation-b');
  assert.deepEqual(await page.evaluate(()=>globalThis.writes),[]);
  assert.equal(await workType.inputValue(),'');
  assert.equal(await charge.isChecked(),false);
  assert.equal(await documents.getByRole('checkbox',{name:/Погоджую/}).count(),0);
  assert.match(await page.getByRole('status').textContent(),/Операцію змінено/);
  await page.getByRole('button',{name:'Publish'}).click();
  await page.getByRole('status').filter({hasText:'Операцію опубліковано.'}).waitFor();
  assert.deepEqual(await page.evaluate(()=>globalThis.writes),[{
   name:'sbuild_publish_client_operation',
   args:{operation:'operation-b',start_day:'2026-11-23',end_day:'2026-11-29',charge_ids:[],p_receipts:[]}
  }]);
  flow.assertClean();
 }finally{
  await flow.context.close();
  await browser.close();
 }
});
