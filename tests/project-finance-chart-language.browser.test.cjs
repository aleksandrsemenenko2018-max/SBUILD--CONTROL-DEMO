const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { test } = require('node:test');
const { launchBrowser } = require('./browser-fixture.cjs');

test('the monthly finance table switches language at mobile width without changing cents or fetching again',async()=>{
 const root=join(__dirname,'..'),app=await readFile(join(root,'app.html'),'utf8');
 const encode=text=>'data:text/javascript;base64,'+Buffer.from(text).toString('base64');
 const dictionary=encode(await readFile(join(root,'modules/app-language.js'),'utf8'));
 const module=encode((await readFile(join(root,'modules/project-finance-chart.js'),'utf8')).replace('./app-language.js',dictionary));
 const panel=app.match(/<details id="projectLedgerChart"[^>]*>[\s\S]*?<\/details>/)?.[0];
 assert.ok(panel);
 const browser=await launchBrowser();
 try{
   const page=await browser.newPage({viewport:{width:360,height:800}});
   const css=app.split('\n').filter(line=>line.startsWith('#projectLedgerChart .finance-chart-table')).join('\n');
   const picker='<select data-app-language><option value="uk">Українська</option><option value="en">English</option><option value="ru">Русский</option></select>';
   await page.setContent('<!doctype html><html><head><style>'+css+'</style></head><body>'+picker+panel+'</body></html>');
   await page.evaluate(async ({dictionary,module})=>{
     const {mountAppLanguage}=await import(dictionary);mountAppLanguage({storage:null});
     const {mountProjectFinanceChart}=await import(module);
     const rows=[
       {kind:'customer_charge',occurred_on:'2026-11-23',amount_cents:'12005',reversed:false},
       {kind:'customer_payment',occurred_on:'2026-11-24',amount_cents:'1012',reversed:false},
       {kind:'customer_advance',occurred_on:'2026-11-25',amount_cents:'31',reversed:false}
     ];
     window.financeReads=[];
     const supabase={async rpc(name,params){
       window.financeReads.push({name,params});
       return {error:null,data:[{cost_cents:'20',customer_value_cents:'2',margin_cents:'-18',priced_issues:1,unpriced_issues:0}]};
     },from(table){
       const query=[];
       return {
        select(fields){query.push(['select',fields]);return this},
        eq(...values){query.push(['eq',...values]);return this},
        neq(...values){query.push(['neq',...values]);return this},
        gte(...values){query.push(['gte',...values]);return this},
        lte(...values){query.push(['lte',...values]);return this},
        order(...values){query.push(['order',...values]);return this},
        range(...values){query.push(['range',...values]);window.financeReads.push({table,query});return Promise.resolve({error:null,data:rows})}
       };
     }};
     mountProjectFinanceChart({supabase,hasOwnerAccess:()=>true,getProjectId:()=> 'p',
       formatCents:amount=>String(amount)+' test-cents'});
     const form=document.querySelector('#financeChartForm');
     form.elements.from.value='2026-11-01';form.elements.to.value='2026-11-30';
     document.querySelector('#projectLedgerChart').open=true;
   },{dictionary,module});
   await page.getByText('Таблиця даних',{exact:true}).click();
   const region=page.getByRole('region',{name:'Таблиця показників за місяцями'});
   await region.focus();await region.press('ArrowRight');
   assert.ok(await region.evaluate(x=>x.scrollLeft>0));
   const cents=await region.locator('tbody td').allTextContents();
   assert.deepEqual(cents,['12005 test-cents','1043 test-cents']);
   await page.locator('[data-app-language]').selectOption('en');
   const english=page.getByRole('region',{name:'Monthly data table'});
   assert.equal(await english.getByRole('columnheader',{name:'Customer charges'}).count(),1);
   assert.match(await english.locator('tbody th').innerText(),/Nov.*2026/);
   assert.deepEqual(await english.locator('tbody td').allTextContents(),cents);
   assert.equal(await page.getByLabel('From',{exact:true}).inputValue(),'2026-11-01');
   assert.equal(await page.getByRole('combobox',{name:'Metric'}).inputValue(),'customer');
   const reads=await page.evaluate(()=>window.financeReads);
   assert.equal(reads.length,1);
   assert.equal(reads[0].table,'sbuild_project_finance_history');
   assert.ok(reads[0].query.some(x=>x.join(':')==='eq:project_id:p'));
   await page.getByRole('combobox',{name:'Metric'}).selectOption('material-issues');
   await page.getByText('Estimated margin · -18 test-cents',{exact:true}).waitFor();
   await page.locator('[data-app-language]').selectOption('uk');
   assert.equal(await page.getByText('Розрахункова маржа · -18 test-cents',{exact:true}).count(),1);
   assert.deepEqual((await page.evaluate(()=>window.financeReads)).at(-1),{
      name:'sbuild_material_issue_margin', params:{p_project_id:'p',p_start:'2026-11-01',p_end:'2026-11-30'}
   });
 }finally{await browser.close();}
});
