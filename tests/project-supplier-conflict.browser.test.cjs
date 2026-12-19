const assert=require('node:assert/strict');
const {test}=require('node:test');
const {launchBrowser,openPage,siteOrigin}=require('./browser-fixture.cjs');

test('a supplier revision conflict keeps the local draft without allowing a stale save',async()=>{
  const browser=await launchBrowser();
  const flow=await openPage(browser,()=>{throw Error('No real backend request expected');});
  try {
    const {page}=flow;
    await page.route(siteOrigin+'/qa-supplier.html',route=>route.fulfill({
      contentType:'text/html; charset=utf-8',body:`<!doctype html><details><summary>Довідник</summary>
        <form hidden><label>Назва<input name="name"></label><label>Архів<input type="checkbox" name="archived"></label>
        <button type="submit">Зберегти</button><button type="button" data-supplier-new>Новий</button></form>
        <p role="status"></p><ul></ul></details>`
    }));
    await page.goto(siteOrigin+'/qa-supplier.html');
    await page.evaluate(async()=>{
      const {mountProjectSupplierDirectory}=await import('/modules/project-supplier-directory.js');
      const panel=document.querySelector('details');
      globalThis.writes=[];
      let row={supplier_id:'synthetic-supplier',name:'Стара назва',archived:false,revision:1};
      const db={async rpc(name,args){
        if(name==='sbuild_project_supplier_directory')return {data:[row]};
        if(name!=='sbuild_save_project_supplier')throw Error('Unexpected call');
        globalThis.writes.push(args);
        if(globalThis.writes.length===1){
          row={...row,name:'Актуальна назва',revision:2};
          return {error:{code:'40001'}};
        }
        row={...row,name:args.p_name,archived:args.p_archived,revision:3};
        return {data:3};
      }};
      mountProjectSupplierDirectory(db,panel,()=>({actor:'synthetic-owner',project:'synthetic-project'})).sync();
      panel.open=true;
    });
    const edit=page.getByRole('button',{name:'Редагувати постачальника'});
    const field=page.getByRole('textbox',{name:'Назва'});
    const archived=page.getByRole('checkbox',{name:'Архів'});
    const save=page.getByRole('button',{name:'Зберегти',exact:true});
    await edit.click();
    await field.fill('Моя незбережена назва');
    await archived.check();
    await save.click();
    await page.getByText('Актуальна назва',{exact:true}).waitFor();
    assert.equal(await field.inputValue(),'Моя незбережена назва');
    assert.equal(await archived.isChecked(),true);
    assert.equal(await save.isDisabled(),true);
    await field.press('Enter');
    assert.equal(await page.evaluate(()=>globalThis.writes.length),1);
    await edit.click();
    assert.equal(await field.inputValue(),'Актуальна назва');
    assert.equal(await save.isEnabled(),true);
    await field.fill('Уточнена назва');
    await save.click();
    await page.getByRole('status').filter({hasText:'Запис постачальника збережено.'}).waitFor();
    assert.deepEqual(await page.evaluate(()=>globalThis.writes.map(row=>row.p_expected_revision)),[1,2]);
    flow.assertClean();
  } finally {await flow.context.close();await browser.close();}
});
