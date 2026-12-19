const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {join}=require('node:path');
const {test}=require('node:test');
const {launchBrowser}=require('./browser-fixture.cjs');

test('ledger reversal copy localizes, keeps recorded amounts and cannot write when the prompt is cancelled',async()=>{
 const root=join(__dirname,'..'),app=await readFile(join(root,'app.html'),'utf8');
 const encode=text=>'data:text/javascript;base64,'+Buffer.from(text).toString('base64');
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
  const css=app.split('\n').filter(line=>line.startsWith('#projectLedgerHistory')||line.startsWith('#projectLedgerMore')).join('\n');
  const picker='<select data-app-language><option value="uk">Українська</option><option value="en">English</option><option value="ru">Русский</option></select>';
  await page.setContent('<!doctype html><html><head><style>button{display:inline-flex}'+css+'</style></head><body>'+
    picker+app.slice(start,end)+'</div></details></body></html>');
  await page.evaluate(async ({lang,ledger})=>{
    const {mountAppLanguage}=await import(lang);mountAppLanguage({storage:null});
    const {mountProjectLedger}=await import(ledger);
    window.writes=[];window.prompts=[];window.nextReason=null;
    window.prompt=question=>{window.prompts.push(question);return window.nextReason};
    const rows=[
      {id:'posted',kind:'customer_charge',amount_cents:'1234',occurred_on:'2026-11-22',description:'Опис проведення QA',reversed:false},
      {id:'reversed',kind:'customer_payment',amount_cents:'500',occurred_on:'2026-11-21',description:'Історичний опис QA',reversed:true}
    ];
    const db={from(){return {
      select(){return this},eq(){return this},order(){return this},
      maybeSingle(){return Promise.resolve({error:null,data:{charged_cents:'1234'}})},
      range(){return Promise.resolve({error:null,data:rows})}
    }},async rpc(name,params){window.writes.push({name,params});return {error:null}}};
    mountProjectLedger(db,()=>true,()=> 'p');
    document.querySelector('#projectLedger').open=true;
  },{lang,ledger});
  const list=page.locator('#projectLedgerHistory'),summary=page.locator('#projectLedgerSummary');
  const posted=list.locator('li').filter({hasText:'Опис проведення QA'});
  const reversed=list.locator('li').filter({hasText:'Історичний опис QA'});
  await posted.waitFor();
  const amount=(await posted.innerText()).match(/12,34\s*грн/)[0];
  assert.equal(await reversed.getByRole('button').count(),0);
  assert.equal(await page.locator('#projectLedgerMore').isVisible(),false);
  const locale=page.locator('[data-app-language]');
  await locale.selectOption('en');
  assert.ok((await posted.innerText()).includes(amount));
  assert.match(await reversed.innerText(),/Customer payment.*Історичний опис QA.*Reversed/s);
  assert.match(await summary.innerText(),/Charged.*12,34/);
  await posted.getByRole('button',{name:'Reverse transaction'}).click();
  assert.deepEqual(await page.evaluate(()=>window.prompts),['Enter the reason for the reversal.']);
  assert.deepEqual(await page.evaluate(()=>window.writes),[]);
  await page.evaluate(()=>window.nextReason='x'.repeat(241));
  await posted.getByRole('button',{name:'Reverse transaction'}).click();
  assert.equal(await page.locator('#projectLedgerStatus').innerText(),'The reason must be no longer than 240 characters.');
  await locale.selectOption('ru');
  assert.equal(await page.locator('#projectLedgerStatus').innerText(),'Причина должна содержать не больше 240 символов.');
  assert.deepEqual(await page.evaluate(()=>window.writes),[]);
 }finally{await browser.close();}
});
