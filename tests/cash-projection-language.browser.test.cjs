const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {join,dirname,resolve}=require('node:path');
const {test}=require('node:test');
const {launchBrowser,openPage,siteOrigin}=require('./browser-fixture.cjs');

// This component uses the real local forecast functions with no network.
function localModules(){
 const memo=new Map();
 async function load(file){
  if(memo.has(file))return memo.get(file);
  let source=await readFile(file,'utf8');
  for(const relative of new Set([...source.matchAll(/from ['"](\.\/[^'"]+)['"]/g)].map(x=>x[1]))){
   const dependency=await load(resolve(dirname(file),relative));
   source=source.replaceAll("'"+relative+"'","'"+dependency+"'").replaceAll('"'+relative+'"','"'+dependency+'"');
  }
  const url='data:text/javascript;base64,'+Buffer.from(source).toString('base64');
  memo.set(file,url);
  return url;
 }
 return load;
}

test('the forecast draft stays local and keeps its signed balances when language changes',async()=>{
 const root=join(__dirname,'..'),app=await readFile(join(root,'app.html'),'utf8'),load=localModules();
 const lang=await load(join(root,'modules/app-language.js'));
 const forecast=await load(join(root,'modules/cash-projection-ui.js'));
 const panel=app.match(/<details id="financeCashProjection"[^>]*>[\s\S]*?<\/details>/)?.[0];
 assert.ok(panel);
 const browser=await launchBrowser();
 try{
  const page=await browser.newPage({viewport:{width:360,height:800}});
  const css=app.split('\n').filter(line=>line.startsWith('#financeCashProjection')||line.startsWith('.cashProjectionSrOnly')).join('\n');
  const picker='<select data-app-language><option value="uk">Українська</option><option value="en">English</option><option value="ru">Русский</option></select>';
  await page.setContent('<!doctype html><html><head><style>'+css+'</style></head><body>'+picker+panel+'</body></html>');
  await page.evaluate(async ({lang,forecast})=>{
    const {mountAppLanguage}=await import(lang);mountAppLanguage({storage:null});
    const {mountCashProjection}=await import(forecast);
    window.calls=[];
    const panel=document.querySelector('#financeCashProjection');
    const controller=mountCashProjection(panel,{async rpc(...values){window.calls.push(values);throw Error('Unexpected backend request')}});
    controller.setScope('owner','p');panel.open=true;
  },{lang,forecast});
  const view=page.locator('#financeCashProjection'),locale=page.locator('[data-app-language]');
  await view.getByLabel('Початковий залишок, грн').fill('10,00');
  await view.getByLabel('Дата руху').fill('2026-11-24');
  await view.getByRole('combobox',{name:'Напрям'}).selectOption('outflow');
  await view.getByLabel('Сума, грн').fill('12,35');
  await view.getByRole('button',{name:'Додати в прогноз'}).click();
  await view.getByText('Локальна чернетка.',{exact:true}).waitFor();
  await locale.selectOption('en');
  assert.equal(await view.getByRole('combobox',{name:'Direction'}).inputValue(),'outflow');
  assert.equal(await view.getByLabel('Opening balance, UAH').inputValue(),'10,00');
  assert.match(await view.locator('ol').innerText(),/balance −2,35.*lowest balance −2,35/s);
  assert.equal(await view.getByRole('button',{name:/Remove from forecast: 2026-11-24.*Outflow.*12,35/}).count(),1);
  await locale.selectOption('ru');
  assert.match(await view.locator('ol').innerText(),/остаток −2,35.*минимальный остаток −2,35/s);
  assert.equal(await view.getByRole('status').innerText(),'Локальный черновик.');
  assert.deepEqual(await page.evaluate(()=>window.calls),[]);
 }finally{await browser.close();}
});

test('forecast comparison reports failure for missing or repeated saved movement lines',async()=>{
 const app=await readFile(join(__dirname,'../app.html'),'utf8');
 const markup=app.match(/<details id="financeCashProjection"[^>]*>[\s\S]+?<\/details>/)?.[0];
 assert.ok(markup);
 const browser=await launchBrowser();
 const flow=await openPage(browser,()=>{throw Error('No live backend');});
 try{
  const {page}=flow;
  const url=siteOrigin+'/qa-cash-compare-full.html';
  await page.route(url,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html>'+markup}));
  await page.goto(url);
  await page.evaluate(async()=>{
   const {mountAppLanguage}=await import('/modules/app-language.js');
   const {mountCashProjection}=await import('/modules/cash-projection-ui.js');
   mountAppLanguage({storage:null});
   const movements=[
    {date:'2026-12-02',direction:'inflow',amountCents:12345},
    {date:'2026-12-03',direction:'outflow',amountCents:9876},
   ];
   const rows=movements.map(({date,direction,amountCents},i)=>({
    line_number:i+1,forecast_date:date,direction,amount_cents:String(amountCents),status:i===0?'unmatched':'single',
   }));
   window.comparisons=[];
   const panel=document.querySelector('#financeCashProjection');
   mountCashProjection(panel,{async rpc(name,args,options){
    if(name==='sbuild_get_cash_projection_draft'&&options?.get===true)
     return {data:{revision:7,opening_cents:100000,movements}};
    if(name!=='sbuild_compare_cash_projection_to_actual')throw Error('Unexpected write or RPC');
    window.comparisons.push(args);
    return {data:window.comparisons.length===1?[rows[0]]:window.comparisons.length===2?[rows[0],rows[0]]:rows};
   }}).setScope('synthetic-owner','synthetic-project');
   panel.open=true;
  });
  const view=page.locator('#financeCashProjection');
  await view.locator('[data-cash-load]').click();
  const status=view.getByRole('status');
  await status.filter({hasText:'Збережений прогноз відкрито.'}).waitFor();
  const compare=view.locator('[data-cash-compare]');
  const results=view.locator('[data-cash-compare-results] > li');
  for(let i=0;i<2;i++){
   await compare.click();
   await page.waitForFunction(n=>window.comparisons.length===n&&!document.querySelector('[data-cash-compare]').disabled,i+1);
   assert.equal(await results.count(),0);
   assert.equal(await status.textContent(),'Не вдалося порівняти прогноз із журналом.');
  }
  await compare.click();
  await status.filter({hasText:'Порівняння за датою, сумою і напрямом не змінює фактичний журнал.'}).waitFor();
  assert.equal(await results.count(),2);
  assert.match(await results.nth(0).innerText(),/2026-12-02.*123,45/);
  assert.match(await results.nth(1).innerText(),/2026-12-03.*98,76/);
  assert.deepEqual(await page.evaluate(()=>window.comparisons),Array(3).fill({p_project_id:'synthetic-project',p_revision:7}));
  flow.assertClean();
 }finally{await flow.context.close();await browser.close();}
});
