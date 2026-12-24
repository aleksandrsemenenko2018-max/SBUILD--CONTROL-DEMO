const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {join}=require('node:path');
const {test}=require('node:test');
const {launchBrowser}=require('./browser-fixture.cjs');

const moduleUrl = source => 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
async function checklistPhotoModuleUrl() {
 const [photoLinks, language] = await Promise.all([
  readFile(join(__dirname,'../modules/checklist-photo-links.js'),'utf8'),
  readFile(join(__dirname,'../modules/app-language.js'),'utf8'),
 ]);
 // data: has no relative base. Keep the actual app language module in this isolated fixture.
 const specifier = "'./app-language.js'";
 assert.equal(photoLinks.split(specifier).length, 2);
 return moduleUrl(photoLinks.replace(specifier, JSON.stringify(moduleUrl(language))));
}


test('confirmed checklist linkage does not disappear when photo details are unavailable', async()=>{
 const url=await checklistPhotoModuleUrl();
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

test('confirmed checklist photo reappears after the same section reopens before its write response', async()=>{
 const url=await checklistPhotoModuleUrl();
 const browser=await launchBrowser();
 try {
  const page=await browser.newPage();
  await page.setContent('<!doctype html><main></main>');
  await page.evaluate(async url=>{
   const {mountChecklistPhotoLinks}=await import(url);
   const host=document.querySelector('main');
   let links=[], room='A';
   window.calls=[];
   window.linkLoads=0;
   const sb={from(name){
    return {select(){return this;},eq(){return this;},order(){return this;},
     then(resolve){
      if(name==='sbuild_checklist_item_photos'){
       window.linkLoads++;
       resolve({data:links.slice(),error:null});
      } else resolve({data:[{id:'photo-a',stage:'after',note:'Підтверджене фото A'}],error:null});
     }};
   },rpc(name,args){
    window.calls.push([name,args]);
    return new Promise(resolve=>{window.finishLink=()=>{
     links=[{item_number:args.p_item_number,photo_id:args.p_photo_id}];resolve({data:true});
    };});
   }};
   mountChecklistPhotoLinks({sb,host,checklist:{id:'check-a',report_id:'report-a'},
    items:[{text:'Перший пункт A'},{text:'Другий пункт A'}],editable:true,isCurrent:()=>room==='A'});
   window.switchRoom=()=>{room='B';};
   host.querySelector('details').open=true;
  },url);
  const step=page.locator('select[name=step]'), button=page.getByRole('button',{name:'Прив’язати фото'});
  await step.selectOption('2');
  await button.click();
  await page.waitForFunction(()=>typeof window.finishLink==='function');
  await page.locator('summary').click();
  await page.waitForFunction(()=>document.querySelector('form').hidden);
  await page.locator('summary').click();
  await page.waitForFunction(()=>window.linkLoads===2 && !document.querySelector('form').hidden);
  await page.evaluate(()=>window.finishLink());
  await page.waitForFunction(()=>!document.querySelector('form button').disabled);
  assert.deepEqual(await page.locator('ol li').allTextContents(),['2. Другий пункт A · after · Підтверджене фото A']);
  assert.equal(await step.inputValue(),'2');
  assert.equal(await page.evaluate(()=>window.linkLoads),3);
  assert.deepEqual(await page.evaluate(()=>window.calls),[
   ['sbuild_link_checklist_item_photo',{p_checklist_id:'check-a',p_item_number:2,p_photo_id:'photo-a'}]
  ]);
  await button.click();
  await page.waitForFunction(()=>window.calls.length===2);
  await page.evaluate(()=>{ window.switchRoom(); window.finishLink(); });
  await page.waitForFunction(()=>!document.querySelector('form button').disabled);
  assert.equal(await page.evaluate(()=>window.linkLoads),3);
 } finally {await browser.close();}
});

test('a disappeared checklist photo is not replaced until the worker chooses again', async()=>{
 const url=await checklistPhotoModuleUrl();
 const browser=await launchBrowser();
 try {
  const page=await browser.newPage();
  await page.setContent('<!doctype html><main></main>');
  await page.evaluate(async url=>{
   const {mountChecklistPhotoLinks}=await import(url);
   const host=document.querySelector('main');
   window.calls=[];
   let photos=[{id:'photo-a',note:'Загальний вид'},{id:'photo-b',note:'Обране примикання'}];
   const sb={from(name){
    return {select(){return this;},eq(){return this;},order(){return this;},
     then(resolve){resolve({data:name==='sbuild_checklist_item_photos'?[]:photos.slice(),error:null});}};
   },rpc(name,args){window.calls.push([name,args]);return Promise.resolve({data:true});}};
   mountChecklistPhotoLinks({sb,host,checklist:{id:'check',report_id:'report'},items:[{text:'Примикання'}],
    editable:true,isCurrent:()=>true});
   window.removeChosen=()=>{photos=photos.filter(row=>row.id!=='photo-b');};
   host.querySelector('details').open=true;
  },url);
  const photo=page.locator('select[name=photo]'), button=page.getByRole('button',{name:'Прив’язати фото'});
  await photo.selectOption('photo-b');
  await page.locator('summary').click();
  await page.waitForFunction(()=>document.querySelector('form').hidden);
  await page.evaluate(()=>window.removeChosen());
  await page.locator('summary').click();
  await button.waitFor();
  await button.click();
  assert.deepEqual(await page.evaluate(()=>window.calls),[]);
  assert.equal(await photo.inputValue(),'');
  await photo.selectOption('photo-a');
  await button.click();
  await page.waitForFunction(()=>window.calls.length===1);
  assert.deepEqual(await page.evaluate(()=>window.calls),[
   ['sbuild_link_checklist_item_photo',{p_checklist_id:'check',p_item_number:1,p_photo_id:'photo-a'}]
  ]);
 } finally {await browser.close();}
});

test('photo linkage UI changes language without changing selected photo or raw captions',async()=>{
 const url=await checklistPhotoModuleUrl();
 const languageUrl=moduleUrl(await readFile(join(__dirname,'../modules/app-language.js'),'utf8'));
 const browser=await launchBrowser();
 try {
  const page=await browser.newPage();
  await page.setContent('<!doctype html><main></main>');
  await page.evaluate(async ({url,languageUrl})=>{
   const {mountAppLanguage}=await import(languageUrl);
   const {mountChecklistPhotoLinks}=await import(url);
   const i18n=mountAppLanguage({document,storage:null});
   window.setLocale=code=>i18n.setLanguage(code);
   window.calls=[];
   const sb={from(name){return {select(){return this;},eq(){return this;},order(){return this;},then(resolve){resolve({data:name==='sbuild_checklist_item_photos'?[{item_number:1,photo_id:'omitted-photo'}]:[{id:'chosen-photo',stage:'after',note:'Тестовий підпис'}]});}};},rpc(name,args){window.calls.push([name,args]);return Promise.resolve({data:false});}};
   mountChecklistPhotoLinks({sb,host:document.querySelector('main'),checklist:{id:'check',report_id:'report'},items:[{text:'Тестовий пункт'}],editable:true,isCurrent:()=>true});
   document.querySelector('details').open=true;
  },{url,languageUrl});
  const photo=page.locator('select[name=photo]');
  await photo.selectOption('chosen-photo');
  await page.evaluate(()=>window.setLocale('en'));
  await page.getByRole('button',{name:'Link photo'}).click();
  await page.getByText('Photo linkage was not confirmed. Try again.').waitFor();
  assert.equal(await photo.inputValue(),'chosen-photo');
  assert.deepEqual(await page.locator('ol li').allTextContents(),['1. Тестовий пункт · Photo linked; details unavailable.']);
  assert.deepEqual(await photo.locator('option').allTextContents(),['after · Тестовий підпис']);
  await page.evaluate(()=>window.setLocale('ru'));
  await page.getByText('Привязка не подтверждена. Попробуйте ещё раз.').waitFor();
  assert.deepEqual(await page.evaluate(()=>window.calls),[['sbuild_link_checklist_item_photo',{p_checklist_id:'check',p_item_number:1,p_photo_id:'chosen-photo'}]]);
  assert.doesNotMatch(await page.locator('main').innerText(),/omitted-photo/);
 } finally {await browser.close();}
});
