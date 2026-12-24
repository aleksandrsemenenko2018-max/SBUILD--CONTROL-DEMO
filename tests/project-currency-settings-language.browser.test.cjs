const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {join}=require('node:path');
const {test}=require('node:test');
const {launchBrowser}=require('./browser-fixture.cjs');

test('project currency settings and historical quote table translate without changing choices, rates or access',async()=>{
 const root=join(__dirname,'..'),app=await readFile(join(root,'app.html'),'utf8');
 const encode=text=>'data:text/javascript;base64,'+Buffer.from(text).toString('base64');
 const dictionary=encode(await readFile(join(root,'modules/app-language.js'),'utf8'));
 const component=async name=>encode((await readFile(join(root,'modules',name),'utf8')).replace('./app-language.js',dictionary));
 const currency=await component('project-currency.js'),history=await component('project-fx-history.js');
 const start=app.indexOf('<details id="projectCurrencySettings"'),end=app.indexOf('<details id="sbuildZoneHierarchy"',start);
 assert.ok(start>=0&&end>start);
 const browser=await launchBrowser();
 try{
  const page=await browser.newPage({viewport:{width:360,height:800}});
  const css=app.split('\n').filter(line=>line.startsWith('#projectFxHistory')||line.startsWith('#projectCurrencyPanel')).join('\n');
  const picker='<select data-app-language><option value="uk">Українська</option><option value="en">English</option><option value="ru">Русский</option></select>';
  await page.setContent('<!doctype html><html><head><style>'+css+'</style></head><body>'+picker+
    app.slice(start,end).replace('id="projectCurrencySettings"','id="projectCurrencySettings" open')+'</body></html>');
  await page.evaluate(async ({dictionary,currency,history})=>{
    const {mountAppLanguage}=await import(dictionary);mountAppLanguage({storage:null});
    const {mountProjectCurrency}=await import(currency),{mountProjectFxHistory}=await import(history);
    window.reads=[];
    const sb={async rpc(name,params){
      window.reads.push({name,params});
      if(name==='sbuild_project_currency')return {data:[{currency:'EUR',revision:7}],error:null};
      if(name==='sbuild_project_fx_quote_history')return {data:[{
        project_id:'p',currency:params.p_currency,quote_currency:'UAH',effective_on:params.p_effective_on,
        revision:3,uah_per_unit:'43.12345678',source_label:'Курс QA'
      }],error:null};
      throw Error('Unexpected write in presentation-only test');
    }};
    const preferences=document.querySelector('#projectCurrencyPanel'),fx=document.querySelector('#projectFxHistory');
    const selector=document.querySelector('#projectCurrencySelect');
    selector.add(new Option('Дім QA','p'));
    const prefs=mountProjectCurrency({sb,panel:preferences}),quotes=mountProjectFxHistory(sb,fx);
    await prefs.setScope({actor:'o',profile:{active:true,role:'owner'},projectId:'p'});
    quotes.setScope('o','p');preferences.open=true;fx.open=true;
    window.disableFx=()=>quotes.setScope(null,null);
  },{dictionary,currency,history});
  const prefs=page.locator('#projectCurrencyPanel'),fx=page.locator('#projectFxHistory');
  await prefs.getByRole('combobox',{name:'Валюта нових операцій'}).selectOption('PLN');
  await fx.getByRole('combobox',{name:'Валюта курсу'}).selectOption('USD');
  await fx.getByLabel('Дата курсу').fill('2026-11-24');
  await fx.getByRole('button',{name:'Показати історію курсу'}).click();
  await fx.getByText('43,12345678',{exact:true}).waitFor();
  await fx.getByRole('textbox',{name:'Гривень за одиницю'}).fill('43,55');
  await fx.getByRole('textbox',{name:'Джерело курсу'}).fill('Чернетка QA');
  const locale=page.locator('[data-app-language]');
  await locale.selectOption('en');
  assert.equal(await prefs.getByRole('combobox',{name:'Currency for new transactions'}).inputValue(),'PLN');
  assert.equal(await prefs.getByText('Current default currency: EUR',{exact:true}).count(),1);
  assert.equal(await fx.getByRole('combobox',{name:'Quote currency'}).inputValue(),'USD');
  assert.equal(await fx.getByLabel('Quote date').inputValue(),'2026-11-24');
  assert.equal(await fx.getByRole('textbox',{name:'UAH per unit'}).inputValue(),'43,55');
  assert.equal(await fx.getByRole('textbox',{name:'Rate source'}).inputValue(),'Чернетка QA');
  const table=fx.getByRole('region',{name:'Rate history table'});
  await table.focus();
  await table.press('ArrowRight');
  assert.ok(await table.evaluate(x=>x.scrollLeft>0));
  assert.deepEqual(await table.locator('tbody td').allTextContents(),['2026-11-24','3','43,12345678','Курс QA']);
  await locale.selectOption('ru');
  assert.equal(await fx.getByRole('region',{name:'Таблица истории курсов'}).getByRole('columnheader',{name:'Редакция'}).count(),1);
  assert.deepEqual(await page.evaluate(()=>window.reads),[
    {name:'sbuild_project_currency',params:{p_project_id:'p'}},
    {name:'sbuild_project_fx_quote_history',params:{p_project_id:'p',p_currency:'USD',p_effective_on:'2026-11-24',p_limit:30}}
  ]);
  await page.evaluate(()=>window.disableFx());
  assert.equal(await fx.isVisible(),false);
 }finally{await browser.close();}
});
