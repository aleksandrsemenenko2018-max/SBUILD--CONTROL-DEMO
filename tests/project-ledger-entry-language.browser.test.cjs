const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { test } = require('node:test');
const { launchBrowser } = require('./browser-fixture.cjs');

test('financial corrections and FX confirmation translate while preserving input and avoiding writes',async()=>{
 const root=join(__dirname,'..'),app=await readFile(join(root,'app.html'),'utf8');
 const encode=value=>'data:text/javascript;base64,'+Buffer.from(value).toString('base64');
 const lang=encode(await readFile(join(root,'modules/app-language.js'),'utf8'));
 const chart=encode('export const mountProjectFinanceChart=()=>({refresh(){},clear(){}});');
 const date=encode("export const todayInKyiv=()=> '2026-11-23';");
 const ledger=encode((await readFile(join(root,'modules/project-finance-ledger.js'),'utf8'))
   .replace('./app-language.js',lang).replace('./project-finance-chart.js',chart).replace('./timekeeping-payroll.js',date));
 const encodeModule=async (file,replacements)=>encode(Object.entries(replacements).reduce((body,[from,to])=>body.replace(from,to),await readFile(join(root,'modules',file),'utf8')));
 const calculator=await encodeModule('finance-adjustment-preview.js',{'./project-finance-ledger.js':ledger});
 const preview=await encodeModule('finance-adjustment-ui.js',{'./app-language.js':lang,'./finance-adjustment-preview.js':calculator});
 const rules=await encodeModule('finance-rules-ui.js',{'./app-language.js':lang,'./finance-adjustment-preview.js':calculator});
 const journal=await encodeModule('payroll-correction-ui.js',{'./app-language.js':lang});
 const adjustments=app.slice(app.indexOf('<details id="financeAdjustmentPreview"'),app.indexOf('<details id="estimateWorkerCosts"'));
 const journalHtml=app.slice(app.indexOf('<button data-payroll-correction-open'),app.indexOf('</section>',app.indexOf('<button data-payroll-correction-open'))+10);
 const start=app.indexOf('<details id="projectLedger"'),end=app.indexOf('<details id="brigadeFinance"',start);
 assert.ok(start>=0&&end>start);
 const browser=await launchBrowser();
 try{
  const page=await browser.newPage({viewport:{width:360,height:800}});
  const css=app.split('\n').filter(line=>/^#(?:projectLedgerForm|weeklyPayrollReview|financeAdjustment)/.test(line)).join('\n');
  const picker='<select data-app-language><option value="uk">Українська</option><option value="en">English</option><option value="ru">Русский</option></select>';
  await page.setContent('<!doctype html><html><head><style>.hidden{display:none!important}.grid{display:grid;grid-template-columns:minmax(0,1fr)}'+css+
    '</style></head><body>'+picker+app.slice(start,end)+'</div></details>'+adjustments+'<div id="weeklyPayrollReview">'+journalHtml+'</div></body></html>');
  await page.evaluate(async ({lang,ledger,preview,rules,journal})=>{
    const {mountAppLanguage}=await import(lang);mountAppLanguage({storage:null});
    const {mountProjectLedger}=await import(ledger);
    window.calls=[];
    const supabase={from(name){
      return {
        select(){return this},eq(){return this},order(){return this},
        maybeSingle(){return Promise.resolve({error:null,data:{}})},
        limit(){return Promise.resolve({error:null,data:[{id:'r',kind:'tax',status:'draft',amount_cents:125,basis_description:'База QA'}]})},
        range(){return Promise.resolve({error:null,data:[]})}
      };
    },rpc(name,params){
      window.calls.push({name,params});
      if(name==='sbuild_payroll_correction_journal')return Promise.resolve({error:null,data:{duty:'approver',items:[{
        full_name:'Працівник QA',worker_id:'worker',paid_amount_cents:1250,adjustment_cents:0,net_cents:1250,
        history:[{state:'proposed',delta_cents:-50,reason:'Підстава QA',proposed_by:'other'}]
      }]}});
      if(name!=='sbuild_project_fx_quote_history')throw Error('Unexpected write '+name);
      return Promise.resolve({error:null,data:[{project_id:'p',currency:'USD',effective_on:'2026-11-24',
       uah_per_unit:'41.12',operation_id:'synthetic-quote',source_label:'Курс QA',revision:3}]});
    }};
    mountProjectLedger(supabase,()=>true,()=> 'p');
    document.querySelector('#projectLedger').open=true;
    const draftPanel=document.querySelector('#financeAdjustmentPreview'), rulePanel=document.querySelector('#financeAdjustmentRules');
    const {mountFinanceAdjustment}=await import(preview),{mountFinanceRules}=await import(rules),{mountPayrollCorrectionJournal}=await import(journal);
    mountFinanceAdjustment(draftPanel).setScope('actor','p');
    mountFinanceRules(supabase,rulePanel).setScope('actor','p');
    draftPanel.open=rulePanel.open=true;
    const journalPanel=document.querySelector('#weeklyPayrollReview');
    mountPayrollCorrectionJournal(supabase,journalPanel,()=>true).enable({actor:'actor',project:'p',week:'2026-11-23'});
    window.fxDialog=null;
    window.confirm=message=>{window.fxDialog=message;return false;};
  },{lang,ledger,preview,rules,journal});
  const form=page.locator('#projectLedgerForm'),locale=page.locator('[data-app-language]');
  await form.getByRole('combobox',{name:'Операція'}).selectOption('customer_payment');
  await form.getByLabel('Дата').fill('2026-11-24');
  await form.getByRole('combobox',{name:'Валюта оплати'}).selectOption('USD');
  await form.getByRole('textbox',{name:'Сума, USD'}).fill('12,35');
  await form.getByRole('textbox',{name:'Опис'}).fill('Платіж QA');
  await form.getByRole('button',{name:'Завантажити курси цієї дати'}).click();
  await form.getByRole('combobox',{name:'Зафіксований курс'}).selectOption('synthetic-quote');
  const draft=page.locator('#financeAdjustmentPreview'), rulesPanel=page.locator('#financeAdjustmentRules');
  await draft.getByRole('combobox',{name:'Вплив на витрати'}).selectOption('cost_decrease');
  await draft.getByRole('textbox',{name:'Опис бази'}).fill('База QA');
  await draft.getByRole('textbox',{name:'Підстава або документ'}).fill('Документ QA');
  await draft.getByRole('textbox',{name:'Сума, грн'}).fill('1,25');
  await draft.getByRole('button',{name:'Розрахувати чернетку'}).click();
  await rulesPanel.getByRole('textbox',{name:'Причина рішення'}).fill('Чернетка правила QA');
  await page.getByRole('button',{name:'Журнал коригувань виплат'}).click();
  const entry=page.locator('[data-payroll-correction-rows]');
  await entry.getByRole('textbox',{name:'Примітка до коригування'}).fill('Примітка QA');
  await locale.selectOption('en');
  assert.match(await draft.getByRole('status').innerText(),/Effect on costs: [−-]1,25/);
  assert.equal(await draft.getByRole('textbox',{name:'Basis description'}).inputValue(),'База QA');
  assert.equal(await draft.getByRole('textbox',{name:'Amount, UAH'}).inputValue(),'1,25');
  assert.match(await rulesPanel.locator('[data-finance-rules] strong').innerText(),/Tax · База QA · 1,25 грн · Draft/);
  assert.equal(await rulesPanel.getByRole('textbox',{name:'Reason for decision'}).inputValue(),'Чернетка правила QA');
  assert.equal(await entry.getByRole('textbox',{name:'Correction note'}).inputValue(),'Примітка QA');
  assert.match(await entry.innerText(),/Recorded amount · 12,50.*Awaiting a decision/s);
  assert.match(await entry.innerText(),/Підстава QA/);
  assert.equal(await entry.getByRole('button',{name:'Approve correction'}).getAttribute('value'),'approve');
  assert.equal(await entry.locator('form').evaluate(x=>x.scrollWidth===x.clientWidth),true);
  await form.getByRole('button',{name:'Record transaction'}).click();
  assert.match(await page.evaluate(()=>window.fxDialog),/Record payment in USD.*507,83.*41[.]12 UAH/);
  assert.equal(await form.getByRole('textbox',{name:'Amount, USD'}).inputValue(),'12,35');
  assert.equal(await form.getByRole('combobox',{name:'Recorded quote'}).inputValue(),'synthetic-quote');
  await locale.selectOption('ru');
  assert.equal(await entry.getByRole('textbox',{name:'Примечание к корректировке'}).inputValue(),'Примітка QA');
  assert.equal(await rulesPanel.getByRole('textbox',{name:'Причина решения'}).inputValue(),'Чернетка правила QA');
  assert.deepEqual(await page.evaluate(()=>window.calls),[
    {name:'sbuild_project_fx_quote_history',params:{p_project_id:'p',p_currency:'USD',p_effective_on:'2026-11-24',p_limit:30}},
    {name:'sbuild_payroll_correction_journal',params:{p_project_id:'p',p_week_start:'2026-11-23'}}
  ]);
 }finally{await browser.close();}
});
