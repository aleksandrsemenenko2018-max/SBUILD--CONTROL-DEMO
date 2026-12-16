const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { test } = require('node:test');
const { launchBrowser } = require('./browser-fixture.cjs');

test('weekly earnings are readable with keyboard and language changes do not alter displayed financial amounts',async()=>{
 const root=join(__dirname,'..');
 const app=await readFile(join(root,'app.html'),'utf8');
 const encode=value=>'data:text/javascript;base64,'+Buffer.from(value).toString('base64');
 const dictionary=encode(await readFile(join(root,'modules/app-language.js'),'utf8'));
 const review=encode('export const mountPayrollReview=()=>({reset(){},refreshIfOpen(){}});');
 const source=(await readFile(join(root,'modules/timekeeping-payroll.js'),'utf8'))
   .replace('./app-language.js',dictionary).replace('./payroll-review-ui.js',review);
 const panel=app.match(/<details id="sbuildWeeklyFinance"[^>]*>[\s\S]*?(?=<details id="weeklyPayrollReview")/)?.[0];
 assert.ok(panel);
 const browser=await launchBrowser();
 try{
   const page=await browser.newPage({viewport:{width:360,height:800}});
   const css=app.split('\n').filter(line=>line.startsWith('#weeklyFinanceTable')).join('\n');
   const picker='<select data-app-language><option value="uk">Українська</option><option value="en">English</option><option value="ru">Русский</option></select>';
   await page.setContent('<!doctype html><html><head><style>'+css+'</style></head><body>'+picker+
      panel+'<details id="weeklyPayrollReview"></details></div></details></body></html>');
   await page.evaluate(async ({dictionary,module})=>{
     const {mountAppLanguage}=await import(dictionary);mountAppLanguage({storage:null});
     const {mountWeeklyPayroll}=await import(module);
     const panel=document.querySelector('#sbuildWeeklyFinance');
     const projects=[{id:'p',name:'Об’єкт QA'}];
     window.fakeCalls=[];
     const sb={async rpc(name,params){
       window.fakeCalls.push({name,params});
       return {error:null,data:[{worker_id:'w',full_name:'Майстер QA',report_count:4,earned_amount:'125.55',
         paid_amount:'100.01',paid_on:'2026-11-29',missing_rate_count:0}]};
     }};
     mountWeeklyPayroll({sb,panel,getState:()=>({user:{id:'owner'},profile:{active:true,role:'owner'},projects})});
     panel.open=true;
     panel.querySelector('#weeklyFinanceDate').value='2026-11-23';
   },{dictionary,module:encode(source)});
   const region=page.getByRole('region',{name:'Таблиця тижневих нарахувань'});
   const earned=region.locator('tbody td').nth(2);
   const paid=region.locator('tbody td').nth(3);
   await earned.waitFor();
   const values=[await earned.innerText(),await paid.innerText()];
   assert.match(values[0],/125,55/);assert.match(values[1],/100,01/);
   await region.focus();
   assert.equal(await region.evaluate(x=>x===document.activeElement&&x.scrollWidth>x.clientWidth),true);
   await page.keyboard.press('ArrowRight');
   await page.waitForFunction(()=>document.querySelector('#weeklyFinanceTable').scrollLeft>0);
   await page.locator('[data-app-language]').selectOption('en');
   const english=page.getByRole('region',{name:'Weekly earnings table'});
   assert.equal(await english.getByRole('columnheader',{name:'Earned',exact:true}).count(),1);
   assert.match(await english.locator('tbody').innerText(),/Майстер QA.*Paid 2026-11-29.*Additional payment.*25,54/s);
   assert.deepEqual([await english.locator('tbody td').nth(2).innerText(),await english.locator('tbody td').nth(3).innerText()],values);
   assert.equal(await panelDate(page),'2026-11-23');
   await page.locator('[data-app-language]').selectOption('ru');
   assert.equal(await page.getByRole('region',{name:'Таблица недельных начислений'}).getByRole('columnheader',{name:'Начислено'}).count(),1);
   assert.ok((await page.evaluate(()=>window.fakeCalls)).every(x=>x.name==='sbuild_weekly_payout_summary'&&x.params.p_project_id==='p'&&x.params.p_week_start==='2026-11-23'));
 }finally{await browser.close();}
});
function panelDate(page){return page.locator('#weeklyFinanceDate').inputValue();}
