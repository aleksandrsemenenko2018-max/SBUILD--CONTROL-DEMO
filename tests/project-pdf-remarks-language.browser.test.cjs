const assert=require('node:assert/strict');
const {test}=require('node:test');
const {launchBrowser,openPage,siteOrigin}=require('./browser-fixture.cjs');

test('drawing remark guidance follows language without losing an in-progress rectangle or note',async()=>{
  const browser=await launchBrowser();
  const flow=await openPage(browser,()=>undefined);
  try{
    const {page}=flow,url=siteOrigin+'/qa-pdf-remark-language.html';
    await page.route(url,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html>
      <select data-app-language><option value="uk">UA</option><option value="en">EN</option><option value="ru">RU</option></select>
      <div id="sheet" style="width:300px;height:120px"></div><main></main>`}));
    await page.goto(url);
    await page.evaluate(async()=>{
      const {mountAppLanguage}=await import('/modules/app-language.js');
      const {mountProjectPdfRemarks}=await import('/modules/project-pdf-remarks.js');
      const projectId='00000000-0000-4000-8000-000000000801',pdfId='00000000-0000-4000-8000-000000000802';
      window.remarkReads=0;window.remarkWrites=0;
      const db={from(){return {select(){return this;},eq(){return this;},order(){return this;},
        async limit(){window.remarkReads++;return {data:[]};}};},rpc(){window.remarkWrites++;throw Error('No write expected');}};
      mountAppLanguage({storage:null});
      const corner=mountProjectPdfRemarks({db,panel:document.querySelector('main'),getScope:()=>({actor:'qa',projectId,role:'foreman'})});
      await corner.attach({frame:document.querySelector('#sheet'),page:1,pdfId,projectId});
    });
    const lang=page.locator('[data-app-language]'), note=page.getByRole('textbox',{name:'Зауваження',exact:true});
    await note.fill('Перевірити межу зони');
    await page.getByRole('combobox',{name:'Позначка',exact:true}).selectOption('area');
    await page.getByRole('button',{name:'Позначити на сторінці'}).click();
    await page.locator('#sheet').click({position:{x:40,y:20}});
    await lang.selectOption('en');
    await page.getByText('Mark the opposite corner.',{exact:true}).waitFor({timeout:1500});
    assert.equal(await page.getByRole('textbox',{name:'Remark',exact:true}).inputValue(),'Перевірити межу зони');
    await page.locator('#sheet').click({position:{x:180,y:80}});
    await lang.selectOption('ru');
    await page.getByText('Отметка выбрана. Введите замечание и сохраните.',{exact:true}).waitFor();
    assert.equal(await page.getByRole('combobox',{name:'Отметка',exact:true}).inputValue(),'area');
    assert.equal(await page.getByRole('button',{name:'Сохранить замечание'}).isEnabled(),true);
    const mark=page.locator('[data-pdf-remark-overlay] > span');
    assert.equal(await mark.count(),1);
    assert.match(await mark.getAttribute('style'),/height: 50%/);
    assert.deepEqual(await page.evaluate(()=>[window.remarkReads,window.remarkWrites]),[1,0]);
    flow.assertClean();
  }finally{await flow.context.close();await browser.close();}
});
