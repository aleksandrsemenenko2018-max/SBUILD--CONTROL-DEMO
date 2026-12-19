const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {join}=require('node:path');
const {test}=require('node:test');
const {launchBrowser}=require('./browser-fixture.cjs');

test('budget copy translates without resetting a draft, changing cents or extending owner access',async()=>{
 const root=join(__dirname,'..'),app=await readFile(join(root,'app.html'),'utf8');
 const encode=text=>'data:text/javascript;base64,'+Buffer.from(text).toString('base64');
 const file=name=>readFile(join(root,'modules',name),'utf8');
 const lang=encode(await file('app-language.js'));
 const stub=encode("export const parseLedgerAmount=()=>{throw Error('Unexpected write');};");
 const plan=encode((await file('project-cost-plan.js')).replace('./app-language.js',lang).replace('./project-finance-ledger.js',stub));
 const a=app.indexOf('<details id="projectCostPlan"'),b=app.indexOf('<details id="financeAdjustmentPreview"',a);
 assert.ok(a>=0&&b>a);
 const browser=await launchBrowser();
 try{
  const page=await browser.newPage({viewport:{width:360,height:800}});
  await page.setContent('<!doctype html><html><body>'+
   '<select data-app-language><option value="uk">Українська</option><option value="en">English</option><option value="ru">Русский</option></select>'+
   app.slice(a,b)+'</body></html>');
  await page.evaluate(async ({lang,plan})=>{
   const {mountAppLanguage}=await import(lang);mountAppLanguage({storage:null});
   const {mountProjectCostPlan}=await import(plan);
   const panel=document.querySelector('#projectCostPlan');
   window.calls=[];window.isOwner=true;
   const sb={from(name){
    const params=[];window.calls.push({name,params});
    return {select(){return this},eq(k,v){params.push([k,v]);return this},order(){return this},limit(){return this},
     async maybeSingle(){return {data:{planned_cents:12527},error:null};},
     insert(){throw Error('Unexpected write');}};
   }};
   window.planView=mountProjectCostPlan(sb,panel,()=>({actor:'qa',project:'p',owner:window.isOwner}));
   window.planView.update(126.55);
   panel.open=true;
  },{lang,plan});
  const panel=page.locator('#projectCostPlan'),locale=page.locator('[data-app-language]');
  const status=panel.getByRole('status');await status.getByText(/Перевитрата/).waitFor();
  await panel.getByLabel('Планова собівартість, грн').fill('130,04');
  await locale.selectOption('en');
  assert.equal(await panel.getByLabel('Planned cost, UAH').inputValue(),'130,04');
  assert.match(await status.innerText(),/Planned: 125,27\s*грн · Over budget: 1,28\s*грн/);
  await locale.selectOption('ru');
  assert.match(await status.innerText(),/План: 125,27\s*грн · Перерасход: 1,28\s*грн/);
  const expected=[{name:'sbuild_project_cost_plans',params:[['project_id','p']]}];
  assert.deepEqual(await page.evaluate(()=>window.calls),expected);
  await page.evaluate(()=>{window.isOwner=false;window.planView.reset();window.planView.update(1);});
  assert.equal(await panel.getByRole('button',{name:'Записать бюджет'}).isDisabled(),true);
  assert.deepEqual(await page.evaluate(()=>window.calls),expected);
 }finally{await browser.close();}
});

test('a late owner budget refresh compares saved cents without overwriting the unsaved amount',async()=>{
 const root=join(__dirname,'..');
 const encode=text=>'data:text/javascript;base64,'+Buffer.from(text).toString('base64');
 const file=name=>readFile(join(root,'modules',name),'utf8');
 const lang=encode(await file('app-language.js'));
 const stub=encode("export const parseLedgerAmount=()=>{throw Error('Unexpected write');};");
 const plan=encode((await file('project-cost-plan.js')).replace('./app-language.js',lang).replace('./project-finance-ledger.js',stub));
 const browser=await launchBrowser();
 try {
  const page=await browser.newPage();
  await page.setContent('<details><summary>План</summary><form><label>Сума<input name=amount></label><button>Save</button></form><p role=status></p></details>');
  await page.evaluate(async ({lang,plan})=>{
    (await import(lang)).mountAppLanguage({storage:null});
    const panel=document.querySelector('details');
    window.sends=0;window.project='A';
    const sb={from(){return {select(){return this},eq(){return this},order(){return this},limit(){return this},
      maybeSingle(){return new Promise(resolve=>{window.finish=cents=>resolve({data:{planned_cents:cents}});});},
      insert(){window.sends++;throw Error('Unexpected write');}};}};
    window.view=(await import(plan)).mountProjectCostPlan(sb,panel,()=>({actor:'owner',project:window.project,owner:true}));
    panel.open=true;
  },{lang,plan});
  await page.waitForFunction(()=>typeof window.finish==='function');
  await page.getByLabel('Сума').fill('130,04');
  await page.evaluate(()=>window.finish(12527));
  await page.getByRole('status').getByText(/125,27/).waitFor();
  assert.equal(await page.getByLabel('Сума').inputValue(),'130,04');
  await page.evaluate(()=>{window.finish=null;window.view.syncScope();window.view.update(126.55);});
  await page.waitForFunction(()=>typeof window.finish==='function');
  await page.evaluate(()=>window.finish(12527));
  await page.getByRole('status').getByText(/Перевитрата/).waitFor();
  assert.equal(await page.getByLabel('Сума').inputValue(),'130,04');
  await page.evaluate(()=>{window.project='B';window.view.syncScope();});
  assert.equal(await page.getByLabel('Сума').inputValue(),'');
  assert.equal(await page.evaluate(()=>window.sends),0);
 } finally {await browser.close();}
});
