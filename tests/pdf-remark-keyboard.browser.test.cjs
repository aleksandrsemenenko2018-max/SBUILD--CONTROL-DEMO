const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {join}=require('node:path');
const {test}=require('node:test');
const {launchBrowser}=require('./browser-fixture.cjs');
test('keyboard can mark both PDF rectangle corners, cancel without writing and save only by explicit action',async()=>{
 const encode=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
 const file=name=>readFile(join(__dirname,'../modules',name),'utf8');
 const languageSrc=encode(await file('app-language.js'));
 const src=encode((await file('project-pdf-remarks.js')).replace('./app-language.js',languageSrc));
 const browser=await launchBrowser();
 try{
  const page=await browser.newPage();
  await page.route('https://mock-keyboard.invalid/',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><div id="frame" style="width:300px;height:300px"></div><main></main>'}));
  await page.goto('https://mock-keyboard.invalid/');
  await page.evaluate(async ({src,languageSrc})=>{
   const {mountAppLanguage}=await import(languageSrc);
   window.language=mountAppLanguage(document);
   const {mountProjectPdfRemarks}=await import(src);
   window.calls=[];
   const db={from(){return {select(){return this;},eq(){return this;},order(){return this;},async limit(){return {data:[]};}};},
    async rpc(name,args){window.calls.push(args);return {data:args.p_remark_id};}};
   const projectId='00000000-0000-4000-8000-000000000010',pdfId='00000000-0000-4000-8000-000000000011';
   const view=mountProjectPdfRemarks({db,panel:document.querySelector('main'),getScope:()=>({actor:'qa',role:'owner',projectId})});
   await view.attach({frame:document.querySelector('#frame'),page:3,pdfId,projectId});
  },{src,languageSrc});
  const place=page.locator('[data-remark-place]'), save=page.locator('[data-remark-save]');
  await page.locator('[data-remark-kind]').selectOption('area');
  await page.locator('[data-remark-note]').fill('Кути QA');
  await place.press('Enter');
  assert.equal(await place.evaluate(node=>document.activeElement===node),true);
  await place.press('ArrowRight');
  const status=page.locator('[data-remark-status]');
  assert.match(await status.textContent(), /^Перший кут: 52% зліва, 50% згори\./);
  await page.evaluate(()=>window.language.setLanguage('en'));
  assert.match(await status.textContent(), /^First corner: 52% from left, 50% from top\./);
  await place.press('Escape');
  assert.equal(await place.getAttribute('aria-pressed'),'false');
  assert.equal(await place.evaluate(node=>document.activeElement===node),true);
  assert.equal(await save.isDisabled(),true);
  assert.equal(await page.evaluate(()=>window.calls.length),0);
  await place.press('Enter');
  await place.press('Enter');
  await place.press('ArrowRight');
  await place.press('ArrowDown');
  await place.press('Enter');
  assert.equal(await save.isEnabled(),true);
  assert.equal(await page.evaluate(()=>window.calls.length),0);
  await save.press('Enter');
  await page.waitForFunction(()=>window.calls.length===1);
  const [r]=await page.evaluate(()=>window.calls);
  assert.deepEqual([r.p_page_number,r.p_x,r.p_y,r.p_width,r.p_height,r.p_note],[3,.5,.5,.02,.02,'Кути QA']);
 } finally {await browser.close();}
});
