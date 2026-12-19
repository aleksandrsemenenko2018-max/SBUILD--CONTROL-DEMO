const assert=require('node:assert/strict');
const {test}=require('node:test');
const {launchBrowser,openPage,siteOrigin}=require('./browser-fixture.cjs');

test('material draft overwrite asks in the selected language and mutates only the local draft after consent',async()=>{
  const browser=await launchBrowser();
  const flow=await openPage(browser,()=>undefined);
  try{
    const {page}=flow, url=siteOrigin+'/qa-material-draft-language.html';
    await page.route(url,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html>
      <select data-app-language><option value="uk">UA</option><option value="en">EN</option><option value="ru">RU</option></select>
      <nav><button data-tab="reports">Reports</button></nav><details id="sbuildMaterials"><summary>Materials</summary>
      <form id="matRequestForm"><input name="material" value="Стара суміш"><input name="unit" value="кг"><input name="qty" value="4">
      <select id="matZone"><option value="">None</option><option value="old" selected>Old zone</option></select></form>
      <p id="matRequestDraftStatus" role="status"></p></details>`}));
    await page.goto(url);
    await page.evaluate(async()=>{
      const {mountAppLanguage}=await import('/modules/app-language.js');
      const {stageMaterialRequestDraft}=await import('/modules/material-request-draft.js');
      mountAppLanguage({storage:null});
      window.confirmedMessages=[];
      window.formSubmits=0;
      document.querySelector('form').addEventListener('submit',e=>{e.preventDefault();window.formSubmits++;});
      window.stage=accept=>{
        window.confirm=message=>{window.confirmedMessages.push(message);return accept;};
        return stageMaterialRequestDraft({material:'Ґрунтовка QA',unit:'л',quantity:2.5});
      };
    });
    const lang=page.locator('[data-app-language]');
    await lang.selectOption('en');
    assert.equal(await page.evaluate(()=>window.stage(false)),false);
    assert.equal(await page.locator('[name=material]').inputValue(),'Стара суміш');
    assert.equal(await page.locator('#matZone').inputValue(),'old');
    const messages=await page.evaluate(()=>window.confirmedMessages);
    assert.match(messages[0],/Copy to the draft: Ґрунтовка QA · 2\.5 л\? The material, quantity and unit in the current draft will be replaced\./);
    await lang.selectOption('ru');
    assert.equal(await page.evaluate(()=>window.stage(true)),true);
    assert.match((await page.evaluate(()=>window.confirmedMessages))[1],/Перенести в черновик: Ґрунтовка QA · 2,5 л\?/);
    assert.equal(await page.locator('[name=material]').inputValue(),'Ґрунтовка QA');
    assert.equal(await page.locator('[name=qty]').inputValue(),'2.5');
    assert.equal(await page.locator('#matZone').inputValue(),'');
    await page.getByText(/Черновик заполнен/).waitFor();
    assert.equal(await page.evaluate(()=>window.formSubmits),0);
    flow.assertClean();
  }finally{await flow.context.close();await browser.close();}
});
