const assert=require('node:assert/strict');
const {join}=require('node:path');
const {test}=require('node:test');
const {launchBrowser,openPage,siteOrigin}=require('./browser-fixture.cjs');

test('the rendered PDF canvas keeps its page identity and translates its accessible name live',async()=>{
 const browser=await launchBrowser();
 const flow=await openPage(browser,()=>{throw Error('No live backend request expected');});
 try{
  const {page}=flow;
  const url=siteOrigin+'/qa-pdf-canvas-language.html';
  await page.route(url,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html>
   <select data-app-language><option value="uk">UA</option><option value="en">EN</option><option value="ru">RU</option></select>
   <input type="file" id="pdf"><input type="number" id="number" value="1"><button id="show">Open</button>
   <div id="page"></div><p id="status" role="status"></p>`}));
  await page.goto(url);
  await page.evaluate(async()=>{
   const {mountAppLanguage}=await import('/modules/app-language.js');
   const {bindPdfPagePreview}=await import('/modules/pdf-page-preview.js');
   mountAppLanguage({storage:null});
   const byId=id=>document.getElementById(id);
   window.visiblePages=[];
   bindPdfPagePreview({input:byId('pdf'),number:byId('number'),button:byId('show'),output:byId('page'),status:byId('status'),
    onPageRendered({canvas,frame,page,pageCount}){window.visiblePages.push({page,pageCount});window.originalCanvas=canvas??frame.firstElementChild;}});
  });
  await page.locator('#pdf').setInputFiles(join(__dirname,'fixtures','estimate-mixed-en.pdf'));
  await page.getByRole('button',{name:'Open'}).click();
  const canvas=page.locator('canvas');
  await canvas.waitFor({timeout:12000});
  const [{pageCount}]=await page.evaluate(()=>window.visiblePages);
  assert.equal(await canvas.getAttribute('aria-label'),'Сторінка 1 з '+pageCount);
  const language=page.locator('[data-app-language]');
  await language.selectOption('en');
  assert.equal(await canvas.getAttribute('aria-label'),'Page 1 of '+pageCount);
  assert.equal(await page.getByRole('img',{name:'Page 1 of '+pageCount}).count(),1);
  await language.selectOption('ru');
  assert.equal(await canvas.getAttribute('aria-label'),'Страница 1 из '+pageCount);
  assert.equal(await page.getByRole('status').textContent(),'Страница 1 из '+pageCount);
  assert.equal(await canvas.evaluate(node=>node===window.originalCanvas),true);
  assert.deepEqual(await page.evaluate(()=>window.visiblePages),[{page:1,pageCount}]);
  flow.assertClean();
 }finally{await flow.context.close();await browser.close();}
});
