const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { test } = require('node:test');
const { launchBrowser } = require('./browser-fixture.cjs');

test('ledger entry labels switch language but retain the selected quote, currency, date and entered amount',async()=>{
 const root=join(__dirname,'..'),app=await readFile(join(root,'app.html'),'utf8');
 const encode=value=>'data:text/javascript;base64,'+Buffer.from(value).toString('base64');
 const lang=encode(await readFile(join(root,'modules/app-language.js'),'utf8'));
 const chart=encode('export const mountProjectFinanceChart=()=>({refresh(){},clear(){}});');
 const date=encode("export const todayInKyiv=()=> '2026-11-23';");
 const ledger=encode((await readFile(join(root,'modules/project-finance-ledger.js'),'utf8'))
   .replace('./app-language.js',lang).replace('./project-finance-chart.js',chart).replace('./timekeeping-payroll.js',date));
 const start=app.indexOf('<details id="projectLedger"'),end=app.indexOf('<details id="brigadeFinance"',start);
 assert.ok(start>=0&&end>start);
 const browser=await launchBrowser();
 try{
  const page=await browser.newPage({viewport:{width:360,height:800}});
  const css=app.split('\n').filter(line=>line.startsWith('#projectLedgerForm')).join('\n');
  const picker='<select data-app-language><option value="uk">Українська</option><option value="en">English</option><option value="ru">Русский</option></select>';
  await page.setContent('<!doctype html><html><head><style>.hidden{display:none!important}.grid{display:grid;grid-template-columns:minmax(0,1fr)}'+css+
    '</style></head><body>'+picker+app.slice(start,end)+'</div></details></body></html>');
  await page.evaluate(async ({lang,ledger})=>{
    const {mountAppLanguage}=await import(lang);mountAppLanguage({storage:null});
    const {mountProjectLedger}=await import(ledger);
    window.calls=[];
    const supabase={from(name){
      return {
        select(){return this},eq(){return this},order(){return this},
        maybeSingle(){return Promise.resolve({error:null,data:{}})},
        range(){return Promise.resolve({error:null,data:[]})}
      };
    },rpc(name,params){
      window.calls.push({name,params});
      return Promise.resolve({error:null,data:[{project_id:'p',currency:'USD',effective_on:'2026-11-24',
       uah_per_unit:'41.12',operation_id:'synthetic-quote',source_label:'Курс QA',revision:3}]});
    }};
    mountProjectLedger(supabase,()=>true,()=> 'p');
    document.querySelector('#projectLedger').open=true;
  },{lang,ledger});
  const form=page.locator('#projectLedgerForm'),locale=page.locator('[data-app-language]');
  await form.getByRole('combobox',{name:'Операція'}).selectOption('customer_payment');
  await form.getByLabel('Дата').fill('2026-11-24');
  await form.getByRole('combobox',{name:'Валюта оплати'}).selectOption('USD');
  await form.getByRole('textbox',{name:'Сума, USD'}).fill('12,35');
  await form.getByRole('textbox',{name:'Опис'}).fill('Платіж QA');
  await form.getByRole('button',{name:'Завантажити курси цієї дати'}).click();
  await form.getByRole('combobox',{name:'Зафіксований курс'}).selectOption('synthetic-quote');
  await locale.selectOption('en');
  assert.equal(await form.getByRole('combobox',{name:'Transaction type'}).inputValue(),'customer_payment');
  assert.equal(await form.getByRole('combobox',{name:'Payment currency'}).inputValue(),'USD');
  assert.equal(await form.getByRole('combobox',{name:'Recorded quote'}).inputValue(),'synthetic-quote');
  assert.equal(await form.getByRole('textbox',{name:'Amount, USD'}).inputValue(),'12,35');
  assert.equal(await form.getByRole('textbox',{name:'Description'}).inputValue(),'Платіж QA');
  assert.equal(await form.getByLabel('Date').inputValue(),'2026-11-24');
  assert.equal(await form.getByRole('combobox',{name:'Recorded quote'}).locator('option').first().textContent(),'Choose a quote');
  await locale.selectOption('ru');
  assert.equal(await form.getByRole('combobox',{name:'Зафиксированный курс'}).inputValue(),'synthetic-quote');
  assert.equal(await form.getByRole('button',{name:'Записать операцию'}).count(),1);
  assert.deepEqual(await page.evaluate(()=>window.calls),[{name:'sbuild_project_fx_quote_history',params:{
    p_project_id:'p',p_currency:'USD',p_effective_on:'2026-11-24',p_limit:30
  }}]);
 }finally{await browser.close();}
});
