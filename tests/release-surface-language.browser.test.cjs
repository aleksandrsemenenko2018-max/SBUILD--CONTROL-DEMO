const assert=require('node:assert/strict');
const {test}=require('node:test');
const {launchBrowser,openPage,siteOrigin}=require('./browser-fixture.cjs');

test('print, warehouse shipments and the PDF page viewer use the chosen locale without changing data',async()=>{
 const browser=await launchBrowser();
 const flow=await openPage(browser,()=>{throw Error('Unexpected live request');});
 try{
  const {page}=flow;
  await flow.context.route(siteOrigin+'/fixture.html',route=>route.fulfill({
   contentType:'text/html; charset=utf-8',
   body:'<!doctype html><select data-app-language><option value="uk">UK</option><option value="en">EN</option><option value="ru">RU</option></select><div id="shipments"></div><input type="file" id="pdf"><input type="number" id="page" value="0"><button id="open">Open</button><p id="pdf-status" role="status"></p><div id="output"></div>'
  }));
  await page.goto(siteOrigin+'/fixture.html');
  await page.evaluate(async()=>{
   const {mountAppLanguage}=await import('/modules/app-language.js');
   const {mountMaterialShipments}=await import('/modules/material-shipment-ui.js');
   const {bindPdfPagePreview}=await import('/modules/pdf-page-preview.js');
   const {renderClientReport}=await import('/modules/client-report.js');
   const $=id=>document.getElementById(id);
   const language=mountAppLanguage({storage:null});
   globalThis.requestCount=0;
   mountMaterialShipments({
    from(){return {select(){return this},eq(){return this},order(){return this},async limit(){requestCount++;return {data:[]};}};},
    async rpc(){requestCount++;return {data:[]};}
   },$('shipments'),{project:'p',request:'r',canManage:true,isCurrent:()=>true});
   bindPdfPagePreview({input:$('pdf'),number:$('page'),button:$('open'),output:$('output'),status:$('pdf-status')});
   const report={project:'Оригінал QA',period:{start:'2026-11-23',end:'2026-11-29'},groups:[['Зона QA',[
    {id:'r',description:'Робота QA',date:'2026-11-27',quantity:'24.5',unit:'м²',subtotal:12550}
   ]]],knownTotal:12550,unpricedCount:0};
   globalThis.preview=()=>{
    const doc=document.implementation.createHTMLDocument();
    doc.body.append(renderClientReport(doc,report,new Map(),[],language.language));
    return {heading:doc.querySelector('h1').textContent,text:doc.body.textContent};
   };
  });
  await page.getByText('Доставка матеріалів',{exact:true}).click();
  await page.getByText('Доставок поки немає.',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Open',exact:true}).click();
  const original=await page.evaluate(()=>globalThis.preview());
  const before=await page.evaluate(()=>globalThis.requestCount);
  await page.locator('[data-app-language]').selectOption('en');
  assert.equal(await page.locator('#pdf-status').textContent(),'Enter a whole page number starting from 1.');
  assert.equal(await page.getByRole('button',{name:'Schedule shipment'}).count(),1);
  const english=await page.evaluate(()=>globalThis.preview());
  assert.equal(english.heading,'Weekly customer report');
  assert.ok(english.text.includes('Work')&&english.text.includes('Оригінал QA')&&english.text.includes('24.5 м²'));
  assert.equal(english.text.match(/125,50\s*₴/u)?.[0],original.text.match(/125,50\s*₴/u)?.[0]);
  await page.locator('[data-app-language]').selectOption('ru');
  assert.equal((await page.evaluate(()=>globalThis.preview())).heading,'Недельный отчёт заказчику');
  assert.equal(await page.getByText('Доставок пока нет.',{exact:true}).count(),1);
  assert.equal(await page.evaluate(()=>globalThis.requestCount),before);
  flow.assertClean();
 }finally{
  await flow.context.close();
  await browser.close();
 }
});
