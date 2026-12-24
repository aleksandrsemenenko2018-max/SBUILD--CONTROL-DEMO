const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { launchBrowser } = require('./browser-fixture.cjs');

test('material handoff localizes empty, pending, acknowledgement, dates, and safe errors', async () => {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    const origin = 'https://mock-routing.invalid';
    await page.route(origin + '/**', route => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/') return route.fulfill({contentType:'text/html',body:'<!doctype html><main></main>'});
      return readFile(join(__dirname,'..',path.slice(1))).then(body => route.fulfill({contentType:'text/javascript',body}));
    });
    await page.goto(origin);
    await page.evaluate(async () => {
      const { mountAppLanguage } = await import('/modules/app-language.js');
      const { mountProcurementRouting } = await import('/modules/procurement-routing-ui.js');
      window.language = mountAppLanguage(document);
      window.calls = [];
      let rows=[], result='notConfirmed', loadFailure=false;
      const at='2026-01-29T08:07:00.000Z';
      const sb={
        from(name) {
          return {select(){return this;},eq(){return this;},order(){return this;},in(){return this;},
            async maybeSingle(){return {data:null};},
            then(done){return Promise.resolve(name==='sbuild_material_request_assignments'
              ? loadFailure ? {error:{message:'private backend example',code:'UNMAPPED'}} : {data:rows}
              : {data:[]}).then(done);}};
        },
        async rpc(name,args){
          if(name==='sbuild_acknowledge_material_request_assignment'){
            window.calls.push(args);
            if(result==='unknown')return {error:{message:'private backend example',code:'UNMAPPED'}};
            if(result==='notConfirmed')return {data:false};
            rows[0].acknowledged_at=at; return {data:true};
          }
          return {data:[]};
        }
      };
      window.setResult=next=>{result=next;};
      window.setLoadFailure=()=>{loadFailure=true;};
      window.populate=()=>{
        rows=[{request_id:'qa-one', manager_id:'foreman', assigned_at:at, acknowledged_at:null, request:{material_name:'Фарба QA',quantity:2,unit:'л',status:'synthetic'}},
          {request_id:'qa-two',manager_id:'other',assigned_at:at,acknowledged_at:null}];
      };
      const view=mountProcurementRouting(sb,document.querySelector('main'),()=>({actor:'foreman',role:'foreman',project:'project'}));
      window.refreshHandoff=()=>view.refresh();
      await view.refresh();
    });
    const main=page.locator('main');
    const status=page.locator('main > [role=status]');
    await page.evaluate(()=>window.language.setLanguage('en'));
    assert.match(await main.textContent(), /No requests have been handed off/);
    await page.evaluate(async()=>{window.populate(); await window.refreshHandoff();});
    assert.match(await main.textContent(), /Фарба QA · 2 л/);
    assert.match(await main.textContent(), /Waiting for the recipient to acknowledge/);
    const at='2026-01-29T08:07:00.000Z';
    const englishDate=await page.evaluate(at=>new Date(at).toLocaleString('en-GB'),at);
    assert.ok((await main.textContent()).includes('Handed off '+englishDate));
    await page.getByRole('button',{name:'Acknowledge request receipt'}).click();
    await page.waitForFunction(()=>document.querySelector('main > [role=status]').textContent==='Request acknowledgement was not confirmed.');
    await page.evaluate(()=>window.language.setLanguage('ru'));
    assert.equal(await status.textContent(),'Подтверждение заявки не получено.');
    const button=page.getByRole('button',{name:'Подтвердить получение заявки'});
    await page.evaluate(()=>window.setResult('unknown'));
    await button.click();
    await page.waitForFunction(()=>document.querySelector('main > [role=status]').textContent==='Не удалось сохранить действие.');
    assert.doesNotMatch(await main.textContent(), /private backend example/);
    await page.evaluate(()=>window.setResult('verified'));
    await button.click();
    await page.waitForFunction(()=>document.querySelector('main > [role=status]').textContent==='Получение подтверждено.');
    const russianDate=await page.evaluate(at=>new Date(at).toLocaleString('ru-RU'),at);
    assert.ok((await main.textContent()).includes('Принято '+russianDate));
    const calls=await page.evaluate(()=>window.calls);
    assert.deepEqual(calls,Array.from({length:3},()=>({p_request_id:'qa-one'})));
    await page.evaluate(async()=>{window.setLoadFailure();await window.refreshHandoff();});
    assert.equal(await status.textContent(),'Не удалось загрузить маршрут заявок.');
    await page.evaluate(()=>window.language.setLanguage('uk'));
    assert.equal(await status.textContent(),'Не вдалося завантажити маршрут заявок.');
  } finally { await browser.close(); }
});
