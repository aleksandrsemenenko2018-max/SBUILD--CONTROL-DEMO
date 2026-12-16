const assert=require('node:assert/strict');
const {test}=require('node:test');
const {launchBrowser,openPage,siteOrigin}=require('./browser-fixture.cjs');

test('private receipt copy consent and status follow language without granting consent or sharing',async()=>{
  const browser=await launchBrowser();
  const flow=await openPage(browser,()=>undefined);
  try {
    const {page}=flow, url=siteOrigin+'/qa-receipt-language.html';
    await page.route(url,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html>
      <select data-app-language><option value="uk">UA</option><option value="en">EN</option><option value="ru">RU</option></select><main></main>`}));
    await page.goto(url);
    await page.evaluate(async()=>{
      const {mountAppLanguage}=await import('/modules/app-language.js');
      const {appendReceiptActions}=await import('/modules/private-receipts.js');
      window.receiptReads=[];
      const sb={storage:{from(bucket){return {async download(path){
        window.receiptReads.push([bucket,path]);
        return {data:new Blob([new Uint8Array([137,80,78,71,13,10,26,10])],{type:'image/png'})};
      }};}}};
      mountAppLanguage({storage:null});
      appendReceiptActions(document.querySelector('main'),{supabase:sb,path:'qa-project/fixture.png',projectId:'qa-project',hasAccess:()=>true});
      Object.defineProperty(navigator,'share',{configurable:true,value:()=>{throw Error('No share expected');}});
      Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>false});
    });
    await page.getByText('Чек',{exact:true}).click();
    await page.locator('[data-app-language]').selectOption('en');
    await page.getByText('The copy may contain personal data. Check who will receive it.').waitFor({timeout:1500});
    const optIn=page.getByRole('checkbox',{name:'I confirm preparing a copy'});
    const prepare=page.getByRole('button',{name:'Prepare a copy'});
    assert.equal(await optIn.isChecked(),false);
    assert.equal(await prepare.isDisabled(),true);
    assert.deepEqual(await page.evaluate(()=>window.receiptReads),[]);
    await optIn.check();
    await prepare.click();
    await page.getByText('The copy is ready.').waitFor();
    await page.locator('[data-app-language]').selectOption('ru');
    await page.getByText('Копия подготовлена.').waitFor();
    assert.equal(await page.getByRole('checkbox',{name:'Подтверждаю подготовку копии'}).isChecked(),true);
    assert.equal(await page.getByRole('button',{name:'Поделиться копией'}).count(),0);
    assert.deepEqual(await page.evaluate(()=>window.receiptReads),[['sbuild-receipts','qa-project/fixture.png']]);
    flow.assertClean();
  }finally{await flow.context.close();await browser.close();}
});
