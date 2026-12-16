const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {join}=require('node:path');
const {test}=require('node:test');
const {launchBrowser}=require('./browser-fixture.cjs');

test('labour, crew and transport analytics localize in place without refetching, changing figures or losing keyboard access',async()=>{
 const root=join(__dirname,'..'),app=await readFile(join(root,'app.html'),'utf8');
 const encode=text=>'data:text/javascript;base64,'+Buffer.from(text).toString('base64');
 const dictionary=encode(await readFile(join(root,'modules/app-language.js'),'utf8'));
 const read=async file=>encode((await readFile(join(root,'modules',file),'utf8')).replace('./app-language.js',dictionary));
 const estimate=await read('estimate-worker-cost-comparison.js'),production=await read('worker-production-finance.js');
 const fragment=(id,next)=>app.slice(app.indexOf('<details id="'+id+'"'),app.indexOf('<details id="'+next+'"'));
 const brigade=await read('brigade-finance.js');
 const stub=encode("export const parseLedgerAmount=()=>{throw Error('Unexpected write');};");
 const transport=encode((await readFile(join(root,'modules','transport-forecast.js'),'utf8')).replace('./app-language.js',dictionary).replace('./project-finance-ledger.js',stub));
 const browser=await launchBrowser();
 try{
  const page=await browser.newPage({viewport:{width:360,height:800}});
  const css=app.split('\n').filter(line=>line.startsWith('#estimateWorkerCosts')||line.startsWith('#workerProductionFinance')).join('\n');
  await page.setContent('<!doctype html><html><head><style>'+css+'</style></head><body>'+
   '<select data-app-language><option value="uk">Українська</option><option value="en">English</option><option value="ru">Русский</option></select>'+
   fragment('estimateWorkerCosts','financeCashProjection') +fragment('brigadeFinance','transportForecast')+fragment('transportForecast','workerProductionFinance')+fragment('workerProductionFinance','projectTransportTrips')+'</body></html>');
  await page.evaluate(async ({dictionary,estimate,production,brigade,transport})=>{
   const {mountAppLanguage}=await import(dictionary);mountAppLanguage({storage:null});
   const {mountEstimateWorkerCosts}=await import(estimate);
   const {mountWorkerProductionFinance}=await import(production);
   const {mountBrigadeFinance}=await import(brigade),{mountTransportForecast}=await import(transport);
   window.calls=[];
   const sb={from(name){
    window.calls.push({name,options:{get:true}});
    return {select(){return this},eq(){return this},order(){return this},async limit(){
     if(name==='sbuild_project_transport_reconciliation')return{error:null,data:[{id:'plan',planned_on:'2026-11-04',
      description:'Доставка QA',planned_cents:1200,actual_cents:500,remaining_cents:700}]};
     if(name==='sbuild_project_finance_history')return{error:null,data:[{id:'actual',occurred_on:'2026-11-04',
      description:'Чек QA',amount_cents:500}]};
     throw Error('Unexpected read: '+name);
    }};
   },async rpc(name,params,options){
    window.calls.push({name,params,options});
    if(name==='sbuild_owner_estimate_worker_plan_fact')return{error:null,data:[{
     estimate_item_id:'29000000-0000-4000-8000-000000000001',currency:'UAH',planned_worker_cents:'21545',
     actual_worker_cents:null,actual_incomplete:true,actual_quantity:7.5,planned_quantity:10,unit:'м²',description:'Штукатурка QA'
    }]};
    if(name==='sbuild_worker_production_finance')return{error:null,data:[{project_id:'p',full_name:'Працівник QA',
     known_gross:215.45,production_by_unit:[{unit:'м²',quantity:7.5}],report_count:2,missing_rate_count:1
    }]};
    if(name==='sbuild_brigade_finance')return{error:null,data:[{team_name:'Бригада QA',week_start:'2026-11-02',
     approved_kopecks:null,pending_kopecks:7700,production_totals:[{unit:'м²',quantity:3}]}]};
    throw Error('Unexpected RPC: '+name);
   }};
   const estimatePanel=document.querySelector('#estimateWorkerCosts');
   mountEstimateWorkerCosts(sb,estimatePanel).setScope('actor','p');
   estimatePanel.open=true;
   const panel=document.querySelector('#workerProductionFinance');
   mountWorkerProductionFinance({sb,panel,getScope:()=>({actor:'actor',projectId:'p'})}).sync();
   panel.open=true;
   const getScope=()=>({actor:'actor',projectId:'p'});
   const crew=document.querySelector('#brigadeFinance'),transportPanel=document.querySelector('#transportForecast');
   mountBrigadeFinance({sb,panel:crew,getScope}).sync();
   mountTransportForecast({sb,panel:transportPanel,getScope}).sync();
   crew.open=transportPanel.open=true;
  },{dictionary,estimate,production,brigade,transport});
  const prod=page.locator('#workerProductionFinance'),cost=page.locator('#estimateWorkerCosts');
  await prod.getByLabel('Початок періоду').fill('2026-11-01');
  await prod.getByLabel('Кінець періоду').fill('2026-11-30');
  await prod.getByRole('button',{name:'Показати нарахування'}).click();
  await prod.getByText('Працівник QA',{exact:false}).waitFor();
  await cost.getByRole('cell',{name:'Невідомо'}).waitFor();
  const crew=page.locator('#brigadeFinance'),transportPanel=page.locator('#transportForecast');
  await crew.getByLabel('Перший тиждень').fill('2026-11-02');
  await crew.getByLabel('Останній тиждень').fill('2026-11-30');
  await crew.getByRole('button',{name:'Показати розподіли'}).click();
  await crew.getByText('Бригада QA',{exact:false}).waitFor();
  await transportPanel.getByText('Доставка QA',{exact:false}).first().waitFor();
  await transportPanel.getByRole('textbox',{name:'Опис'}).fill('Чернетка транспорту QA');
  await page.locator('[data-app-language]').selectOption('en');
  const region=cost.getByRole('region',{name:'Planned and actual cost table'});
  await region.focus();
  await region.press('ArrowRight');
  assert.ok(await region.evaluate(el=>el===document.activeElement&&el.scrollLeft>0));
  assert.equal(await cost.getByRole('button',{name:'Next items'}).isVisible(),false);
  assert.match(await cost.getByRole('row',{name:/Штукатурка QA/}).innerText(),/7.5 \/ 10 м².*215,45 грн.*Unknown.*Incomplete data/s);
  assert.match(await prod.locator('li').innerText(),/Працівник QA · 7,5 м² · Reports: 2 · 215,45\s*грн · Without a rate: 1/);
  assert.equal(await prod.getByLabel('Start of period').inputValue(),'2026-11-01');
  assert.equal(await prod.getByLabel('End of period').inputValue(),'2026-11-30');
  await page.locator('[data-app-language]').selectOption('ru');
  assert.match(await cost.getByRole('row',{name:/Штукатурка QA/}).innerText(),/Неизвестно.*Неполные данные/s);
  const calls=await page.evaluate(()=>window.calls);
  assert.match(await crew.locator('li').innerText(),/Бригада QA.*На согласовании · 77,00\s*грн · 3 м²/);
  assert.match(await transportPanel.locator('li').innerText(),/Доставка QA.*План 12,00.*Остаток 7,00/);
  assert.equal(await transportPanel.getByRole('textbox',{name:'Описание'}).inputValue(),'Чернетка транспорту QA');
  assert.equal(await transportPanel.getByRole('combobox',{name:'Фактический расход'}).inputValue(),'actual');
  assert.equal(calls.length,5);
  assert.ok(calls.every(({options})=>options.get===true));
  assert.deepEqual(calls.find(({name})=>name==='sbuild_worker_production_finance').params,
   {p_project_id:'p',p_start:'2026-11-01',p_end:'2026-11-30'});
 }finally{await browser.close();}
});
