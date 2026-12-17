const assert=require('node:assert/strict');
const {test}=require('node:test');
const {launchBrowser,openPage,siteOrigin}=require('./browser-fixture.cjs');

test('the desktop company ledger never puts stale totals under newer dates',async()=>{
  const browser=await launchBrowser();
  const flow=await openPage(browser,()=>undefined,{viewport:{width:1280,height:800}});
  try{
    const {page}=flow;
    const url=siteOrigin+'/qa-ledger-periods.html';
    await page.route(url,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html>
      <details open><summary>Ledger</summary><form><label>From<input type="date" name="from" required></label>
      <label>To<input type="date" name="to" required></label><button type="submit">Read ledger</button></form>
      <p role="status"></p><div data-company-ledger-result></div></details>`}));
    await page.goto(url);
    await page.evaluate(async()=>{
      const {mountCompanyRecordedLedger}=await import('/modules/company-recorded-ledger.js');
      window.periodReads=[];
      const db={async rpc(name,params,options){
        window.periodReads.push({name,params,options});
        const old=params.p_from==='2026-06-01';
        const result={data:[{currency:'UAH',project_id:'test',project_name:old?'June result':'July result',
          charged_cents:old?'12300':'45600',paid_cents:'0',advance_cents:'0',refunded_cents:'0',transport_cents:'0'}]};
        if(old)return new Promise(resolve=>{window.releaseJune=()=>resolve(result);});
        return result;
      }};
      mountCompanyRecordedLedger(db,document.querySelector('details'),()=>'qa-owner').sync();
      document.querySelector('details').open=true;
    });
    const from=page.getByLabel('From'),to=page.getByLabel('To');
    await from.fill('2026-06-01'); await to.fill('2026-06-30');
    const read=page.getByRole('button',{name:'Read ledger'});
    await read.click();
    await page.waitForFunction(()=>typeof window.releaseJune==='function');
    await from.fill('2026-07-01'); await to.fill('2026-07-31');
    await page.evaluate(async()=>{window.releaseJune(); await new Promise(requestAnimationFrame);});
    assert.equal(await page.getByRole('table').count(),0);
    assert.equal(await to.evaluate(el=>el===document.activeElement),true);
    await read.click();
    await page.getByRole('rowheader',{name:'July result'}).waitFor();
    assert.match(await page.locator('tfoot').innerText(),/456,00/);
    assert.deepEqual((await page.evaluate(()=>window.periodReads)).map(({params,options})=>[params.p_from,params.p_to,options.get]),[
      ['2026-06-01','2026-06-30',true],['2026-07-01','2026-07-31',true],
    ]);
    await to.fill('2026-07-30');
    assert.equal(await page.getByRole('table').count(),0);
    flow.assertClean();
  }finally{await flow.context.close();await browser.close();}
});

test('desktop ledger keeps amount headings visible while keyboard paging reaches totals',async()=>{
  const {readFileSync}=require('node:fs');
  const {join}=require('node:path');
  const app=readFileSync(join(__dirname,'..','app.html'),'utf8');
  const css=app.split('\n').filter(line=>line.startsWith('[data-company-ledger-result]') ||
    line.startsWith('@media') && line.includes('[data-company-ledger-result]')).join('\n');
  const regionMarkup=app.match(/<div data-company-ledger-result[^>]*><\/div>/)?.[0];
  assert.ok(regionMarkup);
  const browser=await launchBrowser();
  const flow=await openPage(browser,()=>{throw Error('No API call to live services expected');},{viewport:{width:1280,height:800}});
  try{
    const {page}=flow;
    const url=siteOrigin+'/qa-ledger-keyboard.html';
    await page.route(url,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html>
      <style>:root{--surface:white} ${css}</style><details open><summary>Ledger</summary>
      <form><label>From<input type="date" name="from" required></label>
      <label>To<input type="date" name="to" required></label><button type="submit">Read ledger</button></form>
      <p role="status"></p>${regionMarkup}</details>`}));
    await page.goto(url);
    await page.evaluate(async()=>{
      const {mountCompanyRecordedLedger}=await import('/modules/company-recorded-ledger.js');
      window.reads=[];
      const data=Array.from({length:80},(_,i)=>({currency:'UAH',project_id:'qa-'+i,project_name:'Об’єкт '+(i+1),
        charged_cents:'12501',paid_cents:'10000',advance_cents:'0',refunded_cents:'0',transport_cents:'0'}));
      const db={async rpc(name,params,options){window.reads.push({name,params,options});return {data};}};
      mountCompanyRecordedLedger(db,document.querySelector('details'),()=>'qa-owner').sync();
      document.querySelector('details').open=true;
    });
    await page.getByLabel('From').fill('2026-06-01'); await page.getByLabel('To').fill('2026-06-30');
    const read=page.getByRole('button',{name:'Read ledger'});
    await read.click();
    const region=page.getByRole('region',{name:'Проведені операції компанії',exact:true});
    assert.equal(await region.getByRole('columnheader').count(),6);
    await read.focus();
    await page.keyboard.press('Tab');
    assert.equal(await region.evaluate(el=>el===document.activeElement),true);
    assert.equal(await region.evaluate(el=>el.scrollHeight>el.clientHeight),true,'ledger needs an internal desktop scroll region');
    await page.keyboard.press('PageDown');
    // A PageDown animation reports scrollTop > 0 before it has passed the
    // caption. Check geometry only after the header would have scrolled away.
    await page.waitForFunction(()=>{
      const ledger=document.querySelector('[data-company-ledger-result]');
      const caption=ledger.querySelector('caption');
      const heading=ledger.querySelector('thead');
      return ledger.scrollTop > caption.offsetHeight + heading.offsetHeight;
    });
    const header=region.getByRole('columnheader').first();
    assert.ok(await header.evaluate(el=>Math.abs(el.getBoundingClientRect().top-
      el.closest('[data-company-ledger-result]').getBoundingClientRect().top)<3));
    await page.keyboard.press('End');
    await page.waitForFunction(()=>{
      const el=document.querySelector('[data-company-ledger-result]');
      return el.scrollHeight-el.clientHeight-el.scrollTop<3;
    });
    assert.equal(await region.getByRole('rowheader',{name:'Об’єкт 80',exact:true}).count(),1);
    assert.match(await region.locator('tfoot').innerText(),/10\s?000,80/);
    assert.deepEqual(await page.evaluate(()=>window.reads),[
      {name:'sbuild_owner_company_ledger_period',params:{p_from:'2026-06-01',p_to:'2026-06-30'},options:{get:true}}
    ]);
    flow.assertClean();
  }finally{await flow.context.close();await browser.close();}
});
