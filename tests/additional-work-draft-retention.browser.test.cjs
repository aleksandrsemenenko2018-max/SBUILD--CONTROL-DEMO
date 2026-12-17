const assert = require('node:assert/strict');
const {test} = require('node:test');
const {launchBrowser,openPage,siteOrigin} = require('./browser-fixture.cjs');

test('acknowledging additional work retains the next draft in its chosen zone',async()=>{
  const browser=await launchBrowser();
  const flow=await openPage(browser,()=>{throw Error('Unexpected server request');});
  try {
    const {page}=flow;
    await flow.context.route(siteOrigin+'/fixture.html',route=>route.fulfill({
      contentType:'text/html; charset=utf-8',
      body:`<!doctype html><details><summary>QA</summary><select data-additional-project></select>
      <p role="status"></p><ol></ol><form hidden><select name="zone"></select>
      <input name="description"><select name="unit"><option>м²</option></select>
      <input type="number" name="quantity"><input name="rate"><select name="currency"><option value=""></option></select>
      <button>Подати</button></form></details>`
    }));
    await page.goto(siteOrigin+'/fixture.html');
    await page.evaluate(async()=>{
      const {mountAdditionalWorkProposals}=await import('/modules/additional-work-proposals.js');
      const panel=document.querySelector('details');
      const db={
        from(name){const data=name==='sbuild_zones' ? [{id:'z1',name:'Перша'},{id:'z2',name:'Друга'}] : [];
          return {select(){return this;},eq(){return this;},order(){return this;},limit(){return {data};},
            then(resolve){return Promise.resolve({data}).then(resolve);}};
        },
        rpc(name,args){
          (globalThis.calls??=[]).push({name,args});
          if (globalThis.calls.length>1) return Promise.resolve({data:args.p_id});
          return new Promise(resolve=>{globalThis.ack=()=>resolve({data:args.p_id});});
        }
      };
      mountAdditionalWorkProposals(db,panel,()=>({actor:'worker',role:'worker',projects:[{id:'p',name:'QA'}]})).sync();
      panel.open=true;
    });
    await page.locator('[data-additional-project]').selectOption('p');
    const zone=page.locator('[name=zone]'), description=page.locator('[name=description]'), quantity=page.locator('[name=quantity]');
    await zone.selectOption('z1');
    await description.fill('Перша пропозиція');
    await quantity.fill('2');
    await page.getByRole('button',{name:'Подати'}).click();
    await page.waitForFunction(()=>typeof globalThis.ack==='function');
    await zone.selectOption('z2');
    await description.fill('Наступна пропозиція');
    await quantity.fill('3');
    await page.evaluate(()=>globalThis.ack());
    await page.getByRole('status').filter({hasText:'Пропозицію збережено.'}).waitFor();
    assert.equal(await zone.inputValue(),'z2');
    assert.equal(await description.inputValue(),'Наступна пропозиція');
    assert.equal(await quantity.inputValue(),'3');
    await page.getByRole('button',{name:'Подати'}).click();
    await page.waitForFunction(()=>globalThis.calls.length===2);
    const [first,second]=await page.evaluate(()=>globalThis.calls.map(({args})=>args));
    assert.notEqual(first.p_id,second.p_id);
    assert.deepEqual([first.p_zone_id,first.p_quantity,second.p_zone_id,second.p_quantity],['z1',2,'z2',3]);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('Enter in the owner’s extra-work reason cannot implicitly approve the proposal',async()=>{
 const browser=await launchBrowser();
 const flow=await openPage(browser,()=>{throw Error('Unexpected server request');});
 try{
  const {page}=flow;
  await flow.context.route(siteOrigin+'/fixture.html',route=>route.fulfill({
   contentType:'text/html; charset=utf-8',
   body:'<!doctype html><details><summary>QA</summary><select data-additional-project></select><p role="status"></p><ol></ol><form hidden><select name="zone"></select></form></details>'
  }));
  await page.goto(siteOrigin+'/fixture.html');
  await page.evaluate(async()=>{
   const {mountAdditionalWorkProposals}=await import('/modules/additional-work-proposals.js');
   const panel=document.querySelector('details');
   const proposal={id:'proposal-a',zone_id:'za',description:'Робота QA',quantity:2,unit:'м²',status:'proposed',proposed_by:'worker'};
   globalThis.calls=[];
   const db={
    from(name){
     const data=name==='sbuild_zones'?[{id:'za',name:'Зала QA'}]:[proposal];
     return {select(){return this;},eq(){return this;},order(){return this;},limit(){return {data};},
      then(resolve){return Promise.resolve({data}).then(resolve);}};
    },
    async rpc(name,args){globalThis.calls.push({name,args});proposal.status=args.p_outcome;return {data:args.p_id};}
   };
   mountAdditionalWorkProposals(db,panel,()=>({actor:'owner',role:'owner',projects:[{id:'p',name:'QA'}]})).sync();
   panel.open=true;
  });
  await page.locator('[data-additional-project]').selectOption('p');
  const reason=page.getByLabel('Причина рішення');
  await reason.fill('Уточнити перелік робіт');
  await reason.press('Enter');
  assert.deepEqual(await page.evaluate(()=>globalThis.calls),[]);
  assert.equal(await reason.inputValue(),'Уточнити перелік робіт');
  const sendBack=page.getByRole('button',{name:'Повернути пропозицію'});
  await sendBack.focus();
  await sendBack.press('Enter');
  await page.getByText(/Робота QA.*Повернуто/).waitFor();
  assert.deepEqual(await page.evaluate(()=>globalThis.calls),[
   {name:'sbuild_review_additional_work',args:{p_id:'proposal-a',p_outcome:'returned',p_reason:'Уточнити перелік робіт'}}
  ]);
  flow.assertClean();
 }finally{await flow.context.close();await browser.close();}
});
