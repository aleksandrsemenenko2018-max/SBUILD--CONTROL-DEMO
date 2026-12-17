const assert = require('node:assert/strict');
const {test} = require('node:test');
const {launchBrowser,openPage,siteOrigin} = require('./browser-fixture.cjs');

test('report payment attribution retains the exact selection until the server confirms that payment', async () => {
  const browser=await launchBrowser();
  const flow=await openPage(browser,()=>{throw Error('No real backend request expected');});
  try {
    const {page}=flow;
    const url=siteOrigin+'/qa-report-payment-ack.html';
    await page.route(url,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html>
      <details><summary>Оплати звіту</summary><form><label>Платіж<select name="payment"></select></label>
      <label><input type="checkbox" name="confirm">Підтвердити</label><button type="submit">Прив’язати</button></form>
      <p role="status"></p><ul></ul></details>`}));
    await page.goto(url);
    await page.evaluate(async()=>{
      const {mountClientReportPayments}=await import('/modules/client-report-payments.js');
      const id='00000000-0000-4000-8000-000000000444';
      const scope={actor:'synthetic-owner',p_project_id:'synthetic-project',p_start:'2026-11-23',p_end:'2026-11-29'};
      let linked=false;
      window.paymentOps=[];
      window.paymentReads=0;
      const sb={
        async rpc(name,args,options){
          if(name==='sbuild_client_report_payments'&&options?.get===true){
            window.paymentReads++;
            return {data:linked?[{payment_id:id,occurred_on:'2026-11-30',amount_cents:'4237'}]:[]};
          }
          if(name!=='sbuild_confirm_client_report_payment')throw Error('Unexpected backend request');
          window.paymentOps.push(args);
          if(window.paymentOps.length===1)return {data:null};
          linked=true;
          return {data:id};
        },
        from(name){
          if(name!=='sbuild_project_finance_history')throw Error('Unexpected table');
          return {select(){return this;},eq(){return this;},order(){return this;},async limit(){
            return {data:[{id,occurred_on:'2026-11-30',description:'Синтетична оплата',amount_cents:'4237'}]};
          }};
        },
      };
      mountClientReportPayments({sb,panel:document.querySelector('details'),getScope:()=>scope});
    });
    await page.getByText('Оплати звіту',{exact:true}).click();
    const payment=page.getByLabel('Платіж');
    const confirm=page.getByRole('checkbox',{name:'Підтвердити'});
    const submit=page.getByRole('button',{name:'Прив’язати'});
    const status=page.getByRole('status');
    const id='00000000-0000-4000-8000-000000000444';
    await payment.selectOption(id);
    await confirm.check();
    await submit.click();
    await page.waitForFunction(()=>window.paymentOps.length===1&&!document.querySelector('form button').disabled);
    assert.equal(await confirm.isChecked(),true);
    assert.equal(await payment.inputValue(),id);
    assert.equal(await page.evaluate(()=>window.paymentReads),1);
    assert.equal(await status.textContent(),'Прив’язку не підтверджено. Перевірте період і платіж.');
    await submit.click();
    await page.getByRole('listitem').filter({hasText:/2026-11-30 · 42,37/}).waitFor();
    assert.equal(await page.evaluate(()=>window.paymentReads),2);
    assert.deepEqual(await page.evaluate(()=>window.paymentOps),Array(2).fill({
      p_project_id:'synthetic-project',p_start:'2026-11-23',p_end:'2026-11-29',p_payment_id:id,p_confirm:true,
    }));
    assert.equal(await payment.isVisible(),false);
    flow.assertClean();
  }finally{await flow.context.close();await browser.close();}
});

test('switching the selected payment requires confirmation of the new exact payment', async () => {
  const browser=await launchBrowser();
  const flow=await openPage(browser,()=>{throw Error('No real backend request expected');});
  try {
    const {page}=flow;
    const url=siteOrigin+'/qa-report-payment-choice.html';
    await page.route(url,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html>
      <details><summary>Оплати звіту</summary><form><label>Платіж<select name="payment"></select></label>
      <label><input type="checkbox" name="confirm">Підтвердити</label><button type="submit">Прив’язати</button></form>
      <p role="status"></p><ul></ul></details>`}));
    await page.goto(url);
    await page.evaluate(async()=>{
      const {mountClientReportPayments}=await import('/modules/client-report-payments.js');
      const scope={actor:'synthetic-owner',p_project_id:'synthetic-project',p_start:'2026-11-23',p_end:'2026-11-29'};
      let linked=false;
      window.paymentOps=[];
      const sb={
        async rpc(name,args){
          if(name==='sbuild_client_report_payments')return {data:linked?[{payment_id:'payment-b',occurred_on:'2026-11-30',amount_cents:5200}]:[]};
          if(name!=='sbuild_confirm_client_report_payment')throw Error('Unexpected backend request');
          window.paymentOps.push(args);
          linked=true;
          return {data:args.p_payment_id};
        },
        from(name){
          if(name!=='sbuild_project_finance_history')throw Error('Unexpected table');
          return {select(){return this;},eq(){return this;},order(){return this;},async limit(){
            return {data:[{id:'payment-a',description:'Попередній платіж',amount_cents:4200},
              {id:'payment-b',description:'Інший платіж',amount_cents:5200}]};
          }};
        },
      };
      mountClientReportPayments({sb,panel:document.querySelector('details'),getScope:()=>scope});
    });
    await page.getByText('Оплати звіту',{exact:true}).click();
    const payment=page.getByLabel('Платіж'), confirm=page.getByRole('checkbox',{name:'Підтвердити'});
    const submit=page.getByRole('button',{name:'Прив’язати'});
    await payment.selectOption('payment-a');
    await confirm.check();
    await payment.selectOption('payment-b');
    await submit.click();
    assert.deepEqual(await page.evaluate(()=>window.paymentOps),[]);
    assert.equal(await confirm.isChecked(),false);
    assert.equal(await payment.inputValue(),'payment-b');
    await payment.selectOption('payment-a');
    await submit.click();
    assert.deepEqual(await page.evaluate(()=>window.paymentOps),[]);
    assert.equal(await confirm.isChecked(),false);
    await payment.selectOption('payment-b');
    await confirm.check();
    await submit.click();
    await page.getByRole('listitem').filter({hasText:/52,00/}).waitFor();
    assert.deepEqual(await page.evaluate(()=>window.paymentOps),[{
      p_project_id:'synthetic-project',p_start:'2026-11-23',p_end:'2026-11-29',p_payment_id:'payment-b',p_confirm:true,
    }]);
    flow.assertClean();
  } finally {await flow.context.close();await browser.close();}
});
