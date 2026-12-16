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
