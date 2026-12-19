const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {join}=require('node:path');
const {test}=require('node:test');
const {launchBrowser}=require('./browser-fixture.cjs');

test('environment readings survive a failed save and step switch without crossing steps or resubmitting',async()=>{
 const src=await readFile(join(__dirname,'../modules/checklist-ambient.js'));
 const url='data:text/javascript;base64,'+src.toString('base64');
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
