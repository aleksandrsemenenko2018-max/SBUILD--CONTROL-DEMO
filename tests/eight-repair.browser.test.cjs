const test=require('node:test');
const assert=require('node:assert/strict');
const {launchBrowser,openPage,siteOrigin}=require('./browser-fixture.cjs');
test('repair guidance follows exact context, locale and reset',async t=>{
 const browser=await launchBrowser(); t.after(()=>browser.close());
 const {page,errors,unexpected}=await openPage(browser,()=>undefined);
 await page.goto(siteOrigin+'/app.html');
 try {
   await page.locator('[data-repair-review]').waitFor({state:'attached'});
 } catch(error) {
   assert.deepEqual(errors,[], 'Uncaught browser errors during boot');
   assert.deepEqual(unexpected,[], 'Unexpected blocked requests during boot');
   throw error;
 }
 await page.evaluate(()=>{
   const panel=document.querySelector('[data-repair-review]');
   document.body.prepend(panel.parentElement,document.querySelector('[data-app-language]'));
   panel.open=true;
 });
 const section=page.locator('[data-repair-review]');
 const action=section.locator('p'), select=section.locator('select');
 await select.selectOption('ce40');
 assert.match(await action.innerText(),/Не виконуйте/);
 await section.locator('input').check();
 await page.locator('select[data-app-language]').first().selectOption('en');
 assert.match(await action.innerText(),/dry cloth/);
 await select.selectOption('acryl-putz-st10');
 assert.equal(await section.locator('input').isChecked(),false);
 assert.match(await action.innerText(),/Hold repair/);
 await page.locator('[data-defect-guidance]').dispatchEvent('reset-repair-review');
 assert.equal(await select.inputValue(),'');
 assert.equal(await action.textContent(),'');
 assert.deepEqual(errors,[], 'Uncaught browser errors');
 assert.deepEqual(unexpected,[], 'Unexpected blocked requests');
});
