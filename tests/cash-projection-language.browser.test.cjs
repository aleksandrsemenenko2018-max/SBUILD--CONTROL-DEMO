const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {join,dirname,resolve}=require('node:path');
const {test}=require('node:test');
const {launchBrowser}=require('./browser-fixture.cjs');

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
