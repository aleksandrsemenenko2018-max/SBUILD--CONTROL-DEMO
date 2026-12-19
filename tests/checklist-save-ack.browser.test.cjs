const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {join}=require('node:path');
const {test}=require('node:test');
const {launchBrowser}=require('./browser-fixture.cjs');

test('a zero-row checklist update does not claim completion or discard the selected step',async()=>{
 const root=join(__dirname,'..');
 const app=await readFile(join(root,'app.html'),'utf8');
 const lang='data:text/javascript;base64,'+(await readFile(join(root,'modules/app-language.js'))).toString('base64');
 const start=app.indexOf(' const list=e("controlQuality");');
 const end=app.indexOf('\n}\ne("controlProject").onchange=',start);
 assert.ok(start>=0&&end>start);
 const browser=await launchBrowser();
 try {
  const page=await browser.newPage();
  await page.setContent('<input id="controlProject" value="p"><main id="controlQuality"></main><p id="status"></p>');
  await page.evaluate(async ({lang,block})=>{
   const {mountAppLanguage}=await import(lang);
   new Function('i18n',`
    const e=id=>document.getElementById(id),actor='a',pid='p',user={id:'a'},profile={role:'worker',active:true};
    const version=1,analyticsVersion=1, mountChecklistPhotoLinks=()=>{},mountQualityDeviations=()=>{},
     mountChecklistPause=()=>{},mountChecklistAmbient=()=>{},mountChecklistThickness=()=>{};
    const authEpoch=1,checklistActionStates=new Map();
    const q={data:[{id:'q',status:'draft',created_by:'a',title:'Огляд QA',ordered_steps:true,
     items:[{done:false,text:'Основа QA'}]}]}; const qualityById=new Map();
    const message=e('status'); window.calls=[]; window.reloads=0;
    async function load(){window.reloads++;}
    const sb={from(name){return {update(fields){
     const filters={};window.calls.push({name,fields,filters});
     return {eq(k,v){filters[k]=v;return this;},then(resolve){resolve({data:null,error:null});},
      select(fields){window.calls.at(-1).returning=fields;return this;},
      async maybeSingle(){return {data:window.calls.length===1?null:{id:'q',status:'submitted'},error:null};}};
    }};}};
   `+block)(mountAppLanguage({storage:null}));
  },{lang,block:app.slice(start,end)});
  const item=page.getByRole('checkbox',{name:'Основа QA'}), submit=page.getByRole('button',{name:'Подати чекліст'});
  await item.check();
  await submit.click();
  const feedback=page.locator('#controlQuality .item').getByRole('status');
  assert.equal(await feedback.textContent(),'Не вдалося підтвердити дію');
  assert.equal(await page.locator('#status').textContent(),'');
  assert.equal(await item.isChecked(),true);
  assert.equal(await submit.isEnabled(),true);
  assert.equal(await page.evaluate(()=>window.reloads),0);
  await submit.click();
  assert.equal(await page.locator('#status').textContent(),'Збережено');
  assert.equal(await feedback.textContent(),'');
  assert.deepEqual(await page.evaluate(()=>window.calls),[1,2].map(()=>({name:'sbuild_quality_checklists',
   fields:{items:[{done:true,text:'Основа QA'}],status:'submitted'},filters:{id:'q',project_id:'p'},returning:'id,status'})));
  assert.equal(await page.evaluate(()=>window.reloads),1);
 } finally {await browser.close();}
});
