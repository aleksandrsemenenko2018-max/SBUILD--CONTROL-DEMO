const assert=require('node:assert/strict');
const {test}=require('node:test');
const {launchBrowser,openPage,siteOrigin}=require('./browser-fixture.cjs');

test('a numerically identical photo measurement retry does not create another measurement',async()=>{
 const browser=await launchBrowser();
 const flow=await openPage(browser,()=>{throw Error('No live backend expected');});
 try{
  const {page}=flow;
  const url=siteOrigin+'/qa-measurement-retry.html';
  await page.route(url,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html>
   <section hidden><form><label>Що виміряли <input name="label" required></label>
   <label>Значення <input name="value" inputmode="decimal" required></label>
   <label>Одиниця <select name="unit"><option value="m">м</option></select></label>
   <button type="submit">Записати розмір</button></form><ul></ul><p role="status"></p></section>`}));
  await page.goto(url);
  await page.evaluate(async()=>{
   const {mountWorkPhotoMeasurements}=await import('/modules/work-photo-measurements.js');
   const records=new Map();
   window.measurementWrites=[];
   const sb={
    from(name){
     if(name!=='sbuild_work_photo_measurements')throw Error('Unexpected read');
     return {select(){return this;},eq(){return this;},async order(){return {data:[...records.values()]};}};
    },
    async rpc(name,args){
     if(name!=='sbuild_record_work_photo_measurement')throw Error('Unexpected RPC');
     window.measurementWrites.push(args);
     if(!records.has(args.p_id))records.set(args.p_id,{photo_id:args.p_photo_id,label:args.p_label,value:args.p_value,unit:args.p_unit});
     return {data:window.measurementWrites.length===1 ? null : args.p_id};
    },
   };
   await mountWorkPhotoMeasurements({sb,panel:document.querySelector('section'),
    getScope:()=>({actor:'synthetic-worker',photoId:'synthetic-photo',canMeasure:true})}).refresh();
  });
  const label=page.getByLabel('Що виміряли');
  const value=page.getByLabel('Значення');
  const submit=page.getByRole('button',{name:'Записати розмір'});
  await label.fill('Ширина стіни');
  await value.fill('2,125');
  await submit.click();
  await page.getByRole('status').filter({hasText:'Збереження не підтверджено.'}).waitFor();
  await value.fill('02.125');
  await submit.click();
  await page.getByText('Ширина стіни · 2.125 м',{exact:true}).first().waitFor();
  const [first,retry]=await page.evaluate(()=>window.measurementWrites);
  assert.deepEqual(retry,first);
  assert.equal(await page.getByRole('listitem').count(),1);

  await label.fill('Ширина стіни');
  await value.fill('2,126');
  await submit.click();
  await page.getByText('Ширина стіни · 2.126 м',{exact:true}).waitFor();
  const third=(await page.evaluate(()=>window.measurementWrites))[2];
  assert.notEqual(third.p_id,first.p_id);
  assert.equal(third.p_value,2.126);
  assert.equal(await page.getByRole('listitem').count(),2);
  flow.assertClean();
 }finally{await flow.context.close();await browser.close();}
});

test('photo measurement UI localizes validation and refusal without changing raw input or RPC values',async()=>{
 const browser=await launchBrowser();const flow=await openPage(browser,()=>{throw Error('No live backend expected');});
 try{
  const {page}=flow,url=siteOrigin+'/qa-measurement-language.html';
  await page.route(url,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><section hidden><form><label>Що виміряли <input name="label"></label><label>Значення <input name="value"></label><label>Одиниця <select name="unit"><option value="m">м</option></select></label><button>Записати розмір</button></form><ul></ul><p role="status"></p></section>`}));
  await page.goto(url);
  await page.evaluate(async()=>{
   const {mountAppLanguage}=await import('/modules/app-language.js');
   const {mountWorkPhotoMeasurements}=await import('/modules/work-photo-measurements.js');
   const i18n=mountAppLanguage({document,storage:null});window.setLocale=code=>i18n.setLanguage(code);
   window.writes=[];
   const sb={from(){return {select(){return this;},eq(){return this;},async order(){return {data:[{photo_id:'photo',label:'Старий вимір',value:1.5,unit:'m'}]};}};},async rpc(name,args){window.writes.push([name,args]);return {data:null};}};
   await mountWorkPhotoMeasurements({sb,panel:document.querySelector('section'),getScope:()=>({actor:'worker',photoId:'photo',canMeasure:true})}).refresh();
  });
  const label=page.locator('input[name=label]'),value=page.locator('input[name=value]'),button=page.locator('form button');
  await label.fill('Ширина стіни');await value.fill('0');await button.click();
  await page.evaluate(()=>window.setLocale('en'));
  await page.getByText('Enter a measurement and its unit.').waitFor();
  assert.equal(await value.inputValue(),'0');
  assert.equal(await label.inputValue(),'Ширина стіни');
  await value.fill('2,125');await button.click();
  await page.getByText('Saving was not confirmed. Retry with the same data.').waitFor();
  await page.evaluate(()=>window.setLocale('ru'));
  await page.getByText('Сохранение не подтверждено. Повторите те же данные.').waitFor();
  assert.equal(await value.inputValue(),'2,125');
  assert.deepEqual(await page.locator('ul li').allTextContents(),['Старий вимір · 1.5 м']);
  const [name,args]=await page.evaluate(()=>window.writes[0]);
  assert.equal(name,'sbuild_record_work_photo_measurement');
  assert.equal(args.p_label,'Ширина стіни');assert.equal(args.p_value,2.125);assert.equal(args.p_unit,'m');
  assert.equal(await page.evaluate(()=>window.writes.length),1);flow.assertClean();
 }finally{await flow.context.close();await browser.close();}
});
