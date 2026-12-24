const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

for (const mode of ['switch language and repaint validation', 'reopen the same project and restore the selected visit']) {
  test('night service can '+mode+' without writing its draft', async () => {
    const browser=await launchBrowser();
    const flow=await openPage(browser,()=>{throw Error('No live host call expected');});
    try {
      const {page}=flow;
      await page.route(siteOrigin+'/night-language-fixture.html',route=>route.fulfill({
        contentType:'text/html',body:'<!doctype html><details hidden></details>'
      }));
      await page.goto(siteOrigin+'/night-language-fixture.html');
      await page.evaluate(async()=>{
        const {mountAppLanguage}=await import('/modules/app-language.js');
        const {mountServiceNightIntervals}=await import('/modules/service-night-intervals.js');
        window.language=mountAppLanguage();
        window.writes=[];
        window.project=projectId=>({profile:{active:true,role:'foreman'},actor:'qa',projectId,enabled:true});
        const panel=document.querySelector('details');
        window.controller=mountServiceNightIntervals({panel,sb:{
          from(table){let id;return {select(){return this;},eq(field,value){id=value;return this;},
            async order(){return {data:table==='sbuild_service_visits'
              ? [{id:'visit-'+id,title:'Робота '+id,scheduled_on:'2026-12-16',status:'scheduled'}] : []};}};},
          rpc(...args){window.writes.push(args);throw Error('Unexpected write');}
        }});
        await window.controller.setScope(window.project('A'));
      });
      const panel=page.locator('details'), selection=panel.locator('[name=nightVisit]');
      const status=panel.getByRole('status'), form=panel.locator('form');
      await panel.locator('summary').click();
      await selection.selectOption('visit-A');
      await panel.getByLabel('Дата початку').fill('2026-12-15');
      await panel.getByLabel('Дата завершення').fill('2026-12-17');
      await panel.getByLabel('Час початку').fill('23:15');
      await panel.getByLabel('Час завершення').fill('02:10');
      await panel.getByLabel('Зміщення на початку').fill('+02:00');
      await panel.getByLabel('Зміщення наприкінці').fill('+02:00');
      if(mode.startsWith('switch')) {
        await form.getByRole('button').click();
        await status.filter({hasText:'Вкажіть дві сусідні дати'}).waitFor();
        await page.evaluate(()=>window.language.setLanguage('en'));
        assert.equal(await panel.locator('summary').textContent(),'Night work for service visits');
        assert.match(await status.textContent(),/two consecutive dates/);
        assert.equal(await selection.locator('option:checked').textContent(),'2026-12-16 · Робота A');
        await page.evaluate(()=>window.language.setLanguage('ru'));
        assert.equal(await panel.getByLabel('Время начала').inputValue(),'23:15');
        assert.match(await status.textContent(),/две соседние даты/);
      } else {
        await panel.locator('summary').click();
        await page.waitForFunction(()=>document.querySelector('[name=nightVisit]').options.length===0);
        await panel.locator('summary').click();
        await selection.locator('option[value="visit-A"]').waitFor({state:'attached'});
        assert.equal(await selection.inputValue(),'visit-A');
        await status.filter({hasText:'нічних робіт ще немає'}).waitFor();
      }
      assert.equal(await selection.inputValue(),'visit-A');
      assert.equal(await form.locator('[name=startOffset]').inputValue(),'+02:00');
      assert.equal(await form.locator('[name=endDate]').inputValue(),'2026-12-17');
      await page.evaluate(()=>window.controller.setScope(window.project('B')));
      assert.equal(await selection.inputValue(),'');
      assert.equal(await form.locator('[name=startOffset]').inputValue(),'');
      assert.deepEqual(await page.evaluate(()=>window.writes),[]);
      flow.assertClean();
    } finally {await flow.context.close();await browser.close();}
  });
}

for (const failure of [false,true]) {
  test('late night service '+(failure?'failure':'success')+' cannot replace a new draft after A to B to A', async () => {
    const browser=await launchBrowser();
    const flow=await openPage(browser,()=>{throw Error('No live host call expected');});
    try {
      const {page}=flow;
      await page.route(siteOrigin+'/night-late-fixture.html',route=>route.fulfill({
        contentType:'text/html',body:'<!doctype html><details hidden></details>'
      }));
      await page.goto(siteOrigin+'/night-late-fixture.html');
      await page.evaluate(async failure=>{
        const {mountAppLanguage}=await import('/modules/app-language.js');
        const {mountServiceNightIntervals}=await import('/modules/service-night-intervals.js');
        mountAppLanguage();
        const panel=document.querySelector('details');
        window.calls=[];
        const controller=mountServiceNightIntervals({panel,sb:{
          from(table){return {select(){return this;},eq(){return this;},async order(){
            return {data:table==='sbuild_service_visits'?['a','b'].map(id=>({id,title:id,scheduled_on:'2026-12-16',status:'scheduled'})):[]};
          }};},
          rpc(name,args){window.calls.push({name,args});return new Promise(resolve=>{
            window.settle=()=>resolve(failure?{error:{code:'23P01'}}:{data:args.p_interval_id});
          });}
        }});
        await controller.setScope({profile:{active:true,role:'foreman'},actor:'qa',projectId:'qa-project',enabled:true});
      },failure);
      const panel=page.locator('details'), selection=panel.locator('[name=nightVisit]'), form=panel.locator('form');
      const field=name=>form.locator('[name='+name+']');
      await panel.locator('summary').click();
      await selection.selectOption('a');
      for(const [name,value] of Object.entries({startDate:'2026-12-15',startTime:'23:15',startOffset:'+02:00',
        endDate:'2026-12-16',endTime:'02:10',endOffset:'+02:00'}))await field(name).fill(value);
      const button=form.getByRole('button');
      await button.click();
      await page.waitForFunction(()=>typeof window.settle==='function');
      await selection.selectOption('b');
      await field('startDate').fill('2026-12-17');
      await selection.selectOption('a');
      await field('startDate').fill('2026-12-18');
      await field('startOffset').fill('+01:00');
      const status=panel.getByRole('status');
      const before=await status.textContent();
      await page.evaluate(()=>window.settle());
      await page.waitForFunction(()=>!document.querySelector('form button').disabled);
      assert.equal(await field('startDate').inputValue(),'2026-12-18');
      assert.equal(await field('startOffset').inputValue(),'+01:00');
      assert.equal(await status.textContent(),before);
      assert.equal(await selection.inputValue(),'a');
      assert.deepEqual(await page.evaluate(()=>window.calls.map(({args})=>[args.p_visit_id,args.p_started_at])),[['a','2026-12-15T23:15+02:00']]);
      flow.assertClean();
    } finally {await flow.context.close();await browser.close();}
  });
}
