const assert=require('node:assert/strict');
const {test}=require('node:test');
const {launchBrowser,openPage,siteOrigin}=require('./browser-fixture.cjs');

test('quality deviation keeps its explanation until the server acknowledges the exact record',async()=>{
  const browser=await launchBrowser();
  const flow=await openPage(browser,()=>{throw Error('No real backend request expected');});
  try {
    const {page}=flow;
    await page.route(siteOrigin+'/qa-deviation.html',route=>route.fulfill({
      contentType:'text/html; charset=utf-8',body:'<!doctype html><main></main>'
    }));
    await page.goto(siteOrigin+'/qa-deviation.html');
    await page.evaluate(async()=>{
      const {mountQualityDeviations}=await import('/modules/quality-deviations.js');
      const rows=new Map();
      globalThis.calls=[];
      const sb={
        from(){return {select(){return this;},eq(){return this;},order(){return this;},async limit(){return {data:[...rows.values()]};}};},
        async rpc(name,args){
          if(name!=='sbuild_propose_quality_deviation')throw Error('Unexpected call');
          globalThis.calls.push(args);
          if(!rows.has(args.p_id))rows.set(args.p_id,{id:args.p_id,description:args.p_description,status:'proposed'});
          return {data:globalThis.calls.length===1?null:args.p_id};
        }
      };
      mountQualityDeviations({sb,host:document.querySelector('main'),checklist:{id:'synthetic-checklist'},mayPropose:true,
        manager:false,actor:'synthetic-worker',isCurrent:()=>true});
    });
    await page.getByText('Відхилення від технології',{exact:true}).click();
    const status=page.getByRole('status');
    await status.filter({hasText:'Заявлених відхилень немає.'}).waitFor();
    const description=page.getByLabel('Пояснення відхилення');
    await description.fill('Зміна підготовки основи потребує перевірки');
    const submit=page.getByRole('button',{name:'Подати відхилення'});
    await submit.click();
    await page.waitForFunction(()=>window.calls.length===1&&!document.querySelector('form button').disabled);
    assert.equal(await description.inputValue(),'Зміна підготовки основи потребує перевірки');
    assert.match(await status.textContent(),/Подання не підтверджено/);
    await submit.click();
    await page.getByRole('listitem').filter({hasText:'Зміна підготовки основи потребує перевірки'}).waitFor();
    const [first,retry]=await page.evaluate(()=>window.calls);
    assert.deepEqual(first,retry);
    assert.equal(await description.inputValue(),'');
    assert.equal(await page.getByRole('listitem').count(),1);
    flow.assertClean();
  } finally {await flow.context.close();await browser.close();}
});

test('quality deviation acknowledgement retains newer unsent edits',async()=>{
  const browser=await launchBrowser();
  const flow=await openPage(browser,()=>{throw Error('No real backend request expected');});
  try {
    const {page}=flow;
    await page.route(siteOrigin+'/qa-deviation.html',route=>route.fulfill({
      contentType:'text/html; charset=utf-8',body:'<!doctype html><main></main>'
    }));
    await page.goto(siteOrigin+'/qa-deviation.html');
    await page.evaluate(async()=>{
      const {mountQualityDeviations}=await import('/modules/quality-deviations.js');
      const rows=[];
      window.sent=[];
      const sb={
        from(){return {select(){return this;},eq(){return this;},order(){return this;},async limit(){return {data:rows};}};},
        async rpc(name,args){
          if(name!=='sbuild_propose_quality_deviation')throw Error('Unexpected call');
          window.sent.push(args);
          if(window.sent.length===1) await new Promise(resolve=>{window.completeFirst=resolve;});
          rows.push({id:args.p_id,description:args.p_description,status:'proposed'});
          return {data:args.p_id};
        }
      };
      mountQualityDeviations({sb,host:document.querySelector('main'),checklist:{id:'synthetic-checklist'},mayPropose:true,
        manager:false,actor:'synthetic-worker',isCurrent:()=>true});
    });
    await page.getByText('Відхилення від технології',{exact:true}).click();
    await page.getByRole('status').filter({hasText:'Заявлених відхилень немає.'}).waitFor();
    const description=page.getByLabel('Пояснення відхилення');
    const submit=page.getByRole('button',{name:'Подати відхилення'});
    await description.fill('Початкове пояснення');
    await submit.click();
    await page.waitForFunction(()=>typeof window.completeFirst==='function');
    await description.fill('Нове пояснення');
    await page.evaluate(()=>window.completeFirst());
    await page.getByRole('listitem').filter({hasText:'Початкове пояснення'}).waitFor();
    assert.equal(await description.inputValue(),'Нове пояснення');
    await submit.click();
    await page.getByRole('listitem').filter({hasText:'Нове пояснення'}).waitFor();
    const [first,second]=await page.evaluate(()=>window.sent);
    assert.equal(first.p_description,'Початкове пояснення');
    assert.equal(second.p_description,'Нове пояснення');
    assert.notEqual(first.p_id,second.p_id);
    assert.equal(await description.inputValue(),'');
    flow.assertClean();
  } finally {await flow.context.close();await browser.close();}
});
