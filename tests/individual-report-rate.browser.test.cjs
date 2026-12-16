const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('owner rate edit is scoped to one report and retries the same data without paying or approving', async () => {
  const browser=await launchBrowser();
  const flow=await openPage(browser,()=>undefined);
  try {
    const { page }=flow;
    await page.route(siteOrigin+'/qa-individual-rate.html',route=>route.fulfill({
      contentType:'text/html; charset=utf-8',
      body:`<!doctype html><article></article><script type="module">
        import { mountIndividualRate } from '/modules/individual-report-rate.js';
        window.rateCalls=[];
        window.reloads=0;
        mountIndividualRate({
          db:{ async rpc(name,data) {
            window.rateCalls.push([name,data]);
            return window.rateCalls.length===1 ? {error:{message:'response lost'}} : {data:data.p_operation_id};
          } },
          container:document.querySelector('article'),report:{id:'qa-report',project_id:'qa-project',worker_rate:null},
          isCurrent:()=>true,reload:()=>{window.reloads++;},
        });
      </script>`,
    }));
    await page.goto(siteOrigin+'/qa-individual-rate.html');
    await page.getByText('Узгодити індивідуальну розцінку',{exact:true}).click();
    await page.getByLabel('Розцінка працівника, грн за одиницю').fill('12,50');
    await page.getByLabel('Підстава узгодженої розцінки').fill('Перевірена ставка');
    const submit=page.getByRole('button',{name:'Зберегти розцінку до погодження'});
    page.once('dialog',d=>d.accept());
    await submit.click();
    await page.getByText(/Не вдалося підтвердити запис/).waitFor();
    page.once('dialog',d=>d.accept());
    await submit.click();
    await page.getByText('Розцінку збережено. Виплату не проведено.').waitFor();
    const { calls, reloads }=await page.evaluate(()=>({calls:window.rateCalls,reloads:window.reloads}));
    assert.equal(calls[0][0],'sbuild_set_preapproval_worker_report_rate');
    assert.deepEqual(calls[0],calls[1]);
    const { p_operation_id, ...fields }=calls[0][1];
    assert.match(p_operation_id,/^[a-f0-9-]{36}$/i);
    assert.deepEqual(fields,{p_project_id:'qa-project',p_report_id:'qa-report',
      p_expected_rate:null,p_worker_rate:'12.50',p_reason:'Перевірена ставка'});
    assert.equal(reloads,1);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});
