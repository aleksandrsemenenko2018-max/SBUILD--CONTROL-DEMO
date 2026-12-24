const assert=require('node:assert/strict');const {test}=require('node:test');const {readFile}=require('node:fs/promises');const {join}=require('node:path');const {launchBrowser}=require('./browser-fixture.cjs');
const moduleUrl=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
test('selected MPI25 preview localizes without rewriting canonical draft checks or source',async()=>{
 const [source,language]=await Promise.all([readFile(join(__dirname,'../modules/known-system-checklists.js'),'utf8'),readFile(join(__dirname,'../modules/app-language.js'),'utf8')]);const languageUrl=moduleUrl(language),url=moduleUrl(source.replace("'./app-language.js'",JSON.stringify(languageUrl)));
 const browser=await launchBrowser();try{const page=await browser.newPage();await page.setContent('<form><select name="specialty"><option value="plaster">Штукатурка</option></select><select name="known_work_system"></select><p data-checklist-system-source></p></form>');
 await page.evaluate(async({url,languageUrl})=>{const {mountAppLanguage}=await import(languageUrl),{mountChecklistSystemSelection,composeKnownChecklist}=await import(url);const i18n=mountAppLanguage({document,storage:null});window.setLocale=code=>i18n.setLanguage(code);const form=document.querySelector('form');mountChecklistSystemSelection(form);window.composeSelected=()=>composeKnownChecklist(form.elements.specialty.value,form.elements.known_work_system.value,['Базова перевірка']);},{url,languageUrl});
 const selection=page.locator('[name=known_work_system]'),preview=page.locator('[data-known-checklist-preview]');assert.equal(await preview.isVisible(),false);
 await selection.selectOption('mpi25-dense-concrete');const expected=await page.evaluate(()=>window.composeSelected());assert.equal(expected.length,4);assert.ok(expected.every(x=>x.done===false));assert.deepEqual(await preview.locator('li').allTextContents(),expected.map(x=>x.text));
 const link=page.locator('[data-checklist-system-source] a');const href=await link.getAttribute('href');assert.equal(href,'https://baumit.ua/files/ua/pdf_files/pds_mpi_25_bua_uk_14549.pdf');
 await page.evaluate(()=>window.setLocale('en'));await preview.getByText(/wait at least 24 hours/).waitFor();assert.equal(await selection.inputValue(),'mpi25-dense-concrete');assert.equal(await link.getAttribute('href'),href);assert.deepEqual(await page.evaluate(()=>window.composeSelected()),expected);
 await page.evaluate(()=>window.setLocale('ru'));await preview.getByText(/выдержать не менее 24 ч/).waitFor();assert.deepEqual(await page.evaluate(()=>window.composeSelected()),expected);
 await selection.selectOption('mpi25-ceramic-brick');assert.equal(await preview.isVisible(),false);
 await page.evaluate(()=>window.setLocale('uk'));await selection.selectOption('mpi25-dense-concrete');assert.deepEqual(await preview.locator('li').allTextContents(),expected.map(x=>x.text));
 }finally{await browser.close();}
});
