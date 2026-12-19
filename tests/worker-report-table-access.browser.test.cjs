const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('worker period report keeps names and quantities in a keyboard-scrollable table', async () => {
  const browser = await launchBrowser();
  const flow = await openPage(browser, () => undefined, {viewport:{width:440,height:920}});
  try {
    const { page } = flow;
    await page.clock.setFixedTime(new Date('2026-12-15T12:00:00Z'));
    const url = siteOrigin + '/worker-report-table-test.html';
    await page.route(url,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:`
      <!doctype html><meta charset="utf-8"><details></details><script type="module">
      import { mountWorkerReportPeriods } from '/modules/worker-report-periods.js';
      const profile={ role:'worker', active:true };
      const row={id:'id',project_id:'A',worker_id:'test',work_date:'2026-12-15',description:'Робота QA',unit:'м²',quantity:7.5,status:'submitted'};
      const db={from(){
        let count=null, after=false;
        const q={
          select(fields,options){if(options?.count==='exact')count=1;return q;},
          eq(){return q;},gte(){return q;},lte(){return q;},order(){return q;},limit(){return q;},
          gt(){after=true;return q;},
          then(resolve,reject){return Promise.resolve({data:after?[]:[row],count}).then(resolve,reject);},
        };
        return q;
      }};
      mountWorkerReportPeriods({db,panel:document.querySelector('details'),
        getState:()=>({user:{id:'test'},profile,projects:[{id:'A',name:'Синтетичний об’єкт'}]})});
      </script>`}));
    await page.goto(url);
    await page.locator('summary').click();
    await page.locator('select[name=project]').selectOption('A');
    await page.locator('button[type=submit]').click();
    const region=page.getByRole('region',{name:'Звіти за вибраний період'});
    await region.getByText('Робота QA',{exact:true}).waitFor();
    await region.focus();
    assert.ok(await region.evaluate(element=>element===document.activeElement && element.scrollWidth>element.clientWidth));
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(()=>document.querySelector('[role=region]').scrollLeft>0);
    assert.match(await region.getByRole('cell',{name:/7,5/}).innerText(),/7,5 м²/);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('desktop worker table keeps column headers visible during keyboard paging through many rows',async()=>{
  const {readFile}=require('node:fs/promises');
  const {join}=require('node:path');
  const app=await readFile(join(__dirname,'..','app.html'),'utf8');
  const desktopRules=app.split('\n').filter(line=>line.startsWith('@media')&&line.includes('data-worker-period-table')).join('\n');
  const browser=await launchBrowser();
  const flow=await openPage(browser,()=>{throw Error('No real backend request expected');},{viewport:{width:1100,height:720}});
  try {
    const {page}=flow;
    await page.clock.setFixedTime(new Date('2026-12-15T12:00:00Z'));
    const url=siteOrigin+'/qa-desktop-worker-table.html';
    await page.route(url,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:`
      <!doctype html><meta charset="utf-8"><style>${desktopRules}</style><details></details><script type="module">
      import {mountWorkerReportPeriods} from '/modules/worker-report-periods.js';
      const rows=Array.from({length:80},(_,index)=>({id:String(index).padStart(3,'0'),project_id:'A',
        worker_id:'test',work_date:'2026-12-15',description:'Робота QA '+index,unit:'м²',quantity:7.5,status:'submitted'}));
      const db={from(){
        const q={select(){return q;},eq(){return q;},gte(){return q;},lte(){return q;},order(){return q;},
          limit(){return Promise.resolve({data:rows,count:rows.length});}};
        return q;
      }};
      mountWorkerReportPeriods({db,panel:document.querySelector('details'),
        getState:()=>({user:{id:'test'},profile:{role:'worker',active:true},projects:[{id:'A',name:'Об’єкт QA'}]})});
      </script>`}));
    await page.goto(url);
    await page.locator('summary').click();
    await page.locator('select[name=project]').selectOption('A');
    await page.locator('button[type=submit]').click();
    const region=page.getByRole('region',{name:'Звіти за вибраний період'});
    assert.equal(await region.getByRole('row').count(),81);
    await region.focus();
    assert.ok(await region.evaluate(node=>node.scrollHeight>node.clientHeight),'long table must page within its own region');
    await page.keyboard.press('PageDown');
    await page.waitForFunction(()=>document.querySelector('[role=region]').scrollTop>100);
    const geometry=await region.evaluate(node=>({
      focused:document.activeElement===node,
      regionTop:node.getBoundingClientRect().top,
      headers:[...node.querySelectorAll('th')].map(header=>({position:getComputedStyle(header).position,
        top:header.getBoundingClientRect().top,bottom:header.getBoundingClientRect().bottom})),
    }));
    assert.equal(geometry.focused,true);
    assert.equal(geometry.headers.length,4);
    assert.ok(geometry.headers.every(head=>head.position==='sticky'&&Math.abs(head.top-geometry.regionTop)<3&&head.bottom>head.top));
    flow.assertClean();
  } finally {await flow.context.close();await browser.close();}
});
