const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { launchBrowser } = require('./browser-fixture.cjs');

test('nested procurement switches language without remounting recipient, shipment, or overrun drafts', async () => {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    const origin = 'https://mock-nested-procurement.invalid';
    await page.route(origin + '/**', route => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/') return route.fulfill({contentType:'text/html',body:'<!doctype html><main></main>'});
      if (!path.startsWith('/modules/')) return route.abort();
      return readFile(join(__dirname,'..',path.slice(1))).then(body => route.fulfill({contentType:'text/javascript',body}));
    });
    await page.goto(origin);
    await page.evaluate(async () => {
      const {mountAppLanguage}=await import('/modules/app-language.js');
      const {mountProcurementPlan}=await import('/modules/procurement-plan.js');
      const {mountMaterialOverrun}=await import('/modules/material-overrun-ui.js');
      const {mountMaterialShipments}=await import('/modules/material-shipment-ui.js');
      window.language=mountAppLanguage();
      window.writes=[];
      const rows={sbuild_material_requests:[{id:'qa-request',material_name:'Фарба QA',quantity:2,unit:'л'}],
        sbuild_material_shipments:[{id:'shipment-1',request_id:'assigned',supplier_name:'Постачальник QA',delivery_on:'2026-01-29',priority:'urgent',status:'planned',revision:1}],
        sbuild_material_overrun_history:[{id:'overrun-1',extra_cents:1240,currency:'UAH',reason:'Підстава QA',status:'proposed',proposed_by:'foreman'}]};
      const db={
        from(name){return {select(){return this;},eq(){return this;},in(){return this;},order(){return this;},
          async limit(){return {data:rows[name]??[]};}};},
        async rpc(name,values){if(name==='sbuild_project_supplier_directory')return {data:[]};
          window.writes.push([name,values]);return {data:values.p_id};}
      };
      const main=document.querySelector('main'),current=()=>true;
      mountProcurementPlan(db,main,{project:'qa',showUnassigned:true,isCurrent:current,
        assignments:[{request_id:'assigned',request:{material_name:'Ґрунт QA',status:'approved'}}],
        manualAssignment:{candidates:new Map([['recipient','Людина QA']]),submit(...args){window.writes.push(args);}}});
      mountMaterialShipments(db,main,{project:'qa',request:'assigned',canManage:true,isCurrent:current});
      mountMaterialOverrun(db,main,{project:'qa',request:'assigned',actor:'owner',owner:true,mayPropose:true,isCurrent:current});
      for(const panel of main.children)panel.open=true;
    });
    const plan=page.locator('main > details').first();
    const shipment=page.locator('[data-material-shipment]');
    const overrun=page.locator('[data-material-overrun]');
    await plan.locator('select').first().selectOption('recipient');
    await shipment.locator('input').first().fill('Мій постачальник');
    await shipment.locator('input[type=date]').fill('2026-03-18');
    await shipment.locator('select').last().selectOption('urgent');
    const review=overrun.locator('form').first(),proposal=overrun.locator('form').last();
    await review.locator('input').fill('Моя причина');
    await proposal.locator('input').nth(0).fill('22.15');
    await proposal.locator('input').nth(1).fill('Моя підстава');
    for(const [lang,expected] of [
      ['en',[/Procurement plan/, /Expected deliveries/, /Supplier history/, /Urgent/, /Overrun approval/, /Under review/, /Approve overrun/]],
      ['ru',[/План закупок/, /Ожидаемые поставки/, /История поставщиков/, /Срочная/, /Согласование перерасхода/, /На рассмотрении/, /Согласовать перерасход/]],
      ['uk',[/План закупівель/, /Очікувані доставки/, /Історія постачальників/, /Термінова/, /Погодження перевитрати/, /На розгляді/, /Погодити перевитрату/]],
    ]) {
      await page.evaluate(lang=>window.language.setLanguage(lang),lang);
      const text=await page.locator('main').textContent();
      for(const re of expected)assert.match(text,re);
      assert.match(text,/Постачальник QA/);
      assert.match(text,/Підстава QA/);
      assert.equal(await plan.locator('select').first().inputValue(),'recipient');
      assert.equal(await shipment.locator('input').first().inputValue(),'Мій постачальник');
      assert.equal(await shipment.locator('input[type=date]').inputValue(),'2026-03-18');
      assert.equal(await shipment.locator('select').last().inputValue(),'urgent');
      assert.equal(await review.locator('input').inputValue(),'Моя причина');
      assert.equal(await proposal.locator('input').nth(0).inputValue(),'22.15');
      assert.equal(await proposal.locator('input').nth(1).inputValue(),'Моя підстава');
      assert.deepEqual(await page.evaluate(()=>window.writes),[]);
    }
  } finally {await browser.close();}
});
