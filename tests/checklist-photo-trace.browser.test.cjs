const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {join}=require('node:path');
const {test}=require('node:test');
const {launchBrowser}=require('./browser-fixture.cjs');

test('confirmed checklist linkage does not disappear when photo details are unavailable', async()=>{
 const url='data:text/javascript;base64,'+(await readFile(join(__dirname,'../modules/checklist-photo-links.js'))).toString('base64');
 const browser=await launchBrowser();
 try {
  const page=await browser.newPage();
  await page.setContent('<!doctype html><main></main>');
  await page.evaluate(async url=>{
   const {mountChecklistPhotoLinks}=await import(url);
   const sb={from(name){
    return {select(){return this;},eq(){return this;},order(){return this;},
     then(resolve){resolve({data:name==='sbuild_checklist_item_photos'?
        [{item_number:1,photo_id:'private-fixture-marker'}]:
        [{id:'other-photo',stage:'after',note:'Доступне фото'}],error:null});}
    };
   },rpc(){throw Error('Unexpected write');}};
   mountChecklistPhotoLinks({sb,host:document.querySelector('main'),checklist:{id:'check',report_id:'report'},
    items:[{text:'Кути гідроізоляції'}],editable:true,isCurrent:()=>true});
   document.querySelector('details').open=true;
  },url);
  await page.getByRole('button',{name:'Прив’язати фото'}).waitFor();
  assert.equal(await page.getByRole('status').textContent(),'');
  assert.deepEqual(await page.locator('ol li').allTextContents(),['1. Кути гідроізоляції · Фото прив’язано; відомості про нього недоступні.']);
  assert.deepEqual(await page.locator('select[name=photo] option').allTextContents(),['after · Доступне фото']);
  assert.doesNotMatch(await page.locator('main').innerText(),/private-fixture-marker/);
 } finally {await browser.close();}
});
