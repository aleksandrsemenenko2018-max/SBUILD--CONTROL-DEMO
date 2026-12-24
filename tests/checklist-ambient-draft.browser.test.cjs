const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {join}=require('node:path');
const {test}=require('node:test');
const {launchBrowser}=require('./browser-fixture.cjs');
const moduleUrl=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
async function ambientUrls(){const [src,language]=await Promise.all([readFile(join(__dirname,'../modules/checklist-ambient.js'),'utf8'),readFile(join(__dirname,'../modules/app-language.js'),'utf8')]); const languageUrl=moduleUrl(language); return {url:moduleUrl(src.replace("'./app-language.js'",JSON.stringify(languageUrl))),languageUrl};}

test('environment readings survive a failed save and step switch without crossing steps or resubmitting',async()=>{
 const {url}=await ambientUrls();
 const browser=await launchBrowser();
 try {
  const page=await browser.newPage();
  await page.setContent('<!doctype html><main></main>');
  await page.evaluate(async url=>{
   const {mountChecklistAmbient}=await import(url);
   window.calls=[];
   const db={from(table){return {select(){return this;},eq(){return this;},order(){return this;},limit(){return this;},
    async maybeSingle(){return {data:table.endsWith('_rules')?{min_c:10,max_c:25,min_rh:30,max_rh:70,project_reference:'QA'}:null};}
   };},rpc(name,payload){window.calls.push([name,payload]);return window.calls.length===1?
     new Promise(resolve=>window.finish=()=>resolve({error:new Error('network')})):Promise.resolve({data:true});}};
   mountChecklistAmbient(db,document.querySelector('main'),{checklist:{id:'check',status:'active'},
    items:[{text:'Крок А'},{text:'Крок Б'}],canEdit:true,canManage:false,isCurrent:()=>true});
   document.querySelector('details').open=true;
  },url);
  const step=page.locator('select'), temp=page.locator('input[name=measured_c]'), humid=page.locator('input[name=measured_rh]');
  await temp.fill('19.5'); await humid.fill('57');
  await page.getByRole('button',{name:'Записати умови'}).click();
  await page.waitForFunction(()=>typeof window.finish==='function');
  await step.selectOption('2');
  assert.equal(await temp.inputValue(),'');
  assert.equal(await humid.inputValue(),'');
  await page.evaluate(()=>window.finish());
  await step.selectOption('1');
  assert.equal(await temp.inputValue(),'19.5');
  assert.equal(await humid.inputValue(),'57');
  assert.equal(await page.evaluate(()=>window.calls.length),1);
  await page.getByRole('button',{name:'Записати умови'}).click();
  await page.getByText('Збережено.',{exact:true}).waitFor();
  assert.equal(await temp.inputValue(),'');
  assert.deepEqual(await page.evaluate(()=>window.calls.map(c=>c[1])),
   [1,1].map(p_step_number=>({p_measured_c:19.5,p_measured_rh:57,p_checklist_id:'check',p_step_number})));
 } finally { await browser.close(); }
});

test('ambient locale updates captions and outside-reading feedback without changing draft or request',async()=>{
 const urls=await ambientUrls(),browser=await launchBrowser();
 try{const page=await browser.newPage();await page.setContent('<main></main>');
 await page.evaluate(async({url,languageUrl})=>{
  const {mountAppLanguage}=await import(languageUrl),{mountChecklistAmbient}=await import(url);
  const i18n=mountAppLanguage({document,storage:null});window.setLocale=code=>i18n.setLanguage(code);window.calls=[];
  let latest={measured_c:28,measured_rh:50};const rule={min_c:10,max_c:25,min_rh:30,max_rh:70,project_reference:'QA: джерело'};
  const db={from(table){return {select(){return this;},eq(){return this;},order(){return this;},limit(){return this;},async maybeSingle(){return {data:table.endsWith('_rules')?rule:latest};}};},rpc(name,args){window.calls.push([name,args]);latest={measured_c:args.p_measured_c,measured_rh:args.p_measured_rh};return Promise.resolve({data:false});}};
  mountChecklistAmbient(db,document.querySelector('main'),{checklist:{id:'check',status:'active'},items:[{text:'Крок А'}],canEdit:true,canManage:false,isCurrent:()=>true});document.querySelector('details').open=true;
 },urls);
 const temp=page.locator('[name=measured_c]'),rh=page.locator('[name=measured_rh]');await temp.fill('27.5');await rh.fill('59');
 await page.evaluate(()=>window.setLocale('en'));await page.getByText('Latest reading: 28 °C · 50% · outside tolerance',{exact:true}).waitFor();
 assert.equal(await temp.inputValue(),'27.5');assert.equal(await rh.inputValue(),'59');
 await page.getByRole('button',{name:'Record conditions'}).click();await page.getByText('Conditions are outside tolerance. A new reading is required to complete the step.').waitFor();
 await page.evaluate(()=>window.setLocale('ru'));await page.getByText('Условия вне допуска. Для завершения шага нужен новый замер.').waitFor();
 assert.deepEqual(await page.evaluate(()=>window.calls),[['sbuild_record_checklist_ambient',{p_measured_c:27.5,p_measured_rh:59,p_checklist_id:'check',p_step_number:1}]]);
 await page.getByText('10–25 °C · 30–70% · QA: джерело',{exact:true}).waitFor();
 }finally{await browser.close();}
});
