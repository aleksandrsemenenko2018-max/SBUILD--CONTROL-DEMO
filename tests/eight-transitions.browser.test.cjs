const test=require('node:test');
const assert=require('node:assert/strict');
const {launchBrowser,openPage,siteOrigin}=require('./browser-fixture.cjs');
test('documented gates, catalog search and defect language share a live app without losing input', {timeout:30000},async t=>{
 const browser=await launchBrowser();
 t.after(()=>browser.close());
 const {page}=await openPage(browser,()=>undefined);
 const failures=[];
 page.on('pageerror',e=>failures.push(e.message));
 await page.goto(siteOrigin+'/app.html');
 assert.equal(await page.locator('[data-layer-review]').count(),1,JSON.stringify(failures));
 await page.evaluate(()=>{
   // Isolate the real mounted controls from unrelated role panels.
   for(const selector of ['#materialReference','[data-defect-guidance]','select[data-app-language]']){
     const el=document.querySelector(selector);document.body.prepend(el);el.open=true;
   }
   document.querySelector('[data-layer-review]').open=true;
 });
 const panel=page.locator('[data-layer-review]');
 const gate=panel.locator('select').first(),status=panel.locator('[role=status]');
 await gate.selectOption('ct48');
 assert.match(await status.innerText(),/заблоковано/);
 for(const choice of await panel.locator('div select').all())await choice.selectOption('yes');
 const elapsed=panel.locator('input');
 await elapsed.fill('24');
 assert.match(await status.innerText(),/Крок 3.*Зупиніть/);
 const search=page.locator('[data-reference-search]');
 await search.fill('CT 48');
 const card=page.locator('[data-sheet-guide="ct48"]');
 await card.evaluate(el=>el.open=true);
 const defect=page.locator('[data-defect-guidance] > label select');
 await defect.selectOption('cl152-open-joint');
 const lang=page.locator('select[data-app-language]').first();
 for(const [locale,expected,advice] of [['en',/Step 3/,/Stop tiling/],['ru',/Шаг 3/,/Остановите облицовку/],['uk',/Крок 3/,/Зупиніть облицювання/]]){
   await lang.selectOption(locale);
   assert.match(await status.innerText(),expected);
   assert.match(await page.locator('[data-defect-guidance-result]').textContent(),advice);
   assert.equal(await elapsed.inputValue(),'24');
   assert.equal(await search.inputValue(),'CT 48');
   assert.ok(await card.isVisible());
   assert.equal(await card.locator('a').first().getAttribute('href'),(await panel.locator('a').getAttribute('href')).split('#')[0]);
 }
 await elapsed.fill('72');
 assert.match(await status.innerText(),/Передайте на огляд/);
 await gate.selectOption('ct54');
 assert.equal(await panel.locator('input').inputValue(),'');
 assert.match(await status.innerText(),/заблоковано/);
 assert.deepEqual(failures,[]);
});
