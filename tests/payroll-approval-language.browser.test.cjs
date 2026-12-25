const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {join}=require('node:path');
const {test}=require('node:test');
const {launchBrowser}=require('./browser-fixture.cjs');

test('payroll approval labels translate without editing amounts, notes or the delegated action scope',async()=>{
 const root=join(__dirname,'..'),app=await readFile(join(root,'app.html'),'utf8');
 const encode=text=>'data:text/javascript;base64,'+Buffer.from(text).toString('base64');
 const dictionary=encode(await readFile(join(root,'modules/app-language.js'),'utf8'));
 const journal=encode('export const mountPayrollCorrectionJournal=()=>({reset(){},enable(){}});');
 const review=encode((await readFile(join(root,'modules/payroll-review-ui.js'),'utf8'))
   .replace('./app-language.js',dictionary).replace('./payroll-correction-ui.js',journal));
 const start=app.indexOf('<details id="weeklyPayrollReview"'),end=app.indexOf('<button data-payroll-correction-open',start);
 assert.ok(start>=0&&end>start);
 const browser=await launchBrowser();
 try{
  const page=await browser.newPage({viewport:{width:360,height:800}});
  const css=app.split('\n').filter(line=>line.startsWith('#weeklyPayrollReview')).join('\n');
  const picker='<select data-app-language><option value="uk">Українська</option><option value="en">English</option><option value="ru">Русский</option></select>';
  await page.setContent('<!doctype html><html><head><style>'+css+'</style></head><body>'+picker+app.slice(start,end)+'</details></body></html>');
  await page.evaluate(async ({dictionary,review})=>{
    const {mountAppLanguage}=await import(dictionary);mountAppLanguage({storage:null});
    const {mountPayrollReview}=await import(review);
    window.observed=[];
    const items=[
      {worker_id:'worker1',missing_rate_count:0,full_name:'Працівник QA',earned_amount:215.45,reviewed_amount:215.45,state:'reviewed',reviewed_by:'other',revision:2},
      {worker_id:'mixed',full_name:'Mixed QA',earned_amount:215.45,missing_rate_count:1,reviewed_amount:215.45,state:'reviewed',reviewed_by:'other',revision:2},
      {worker_id:'actor',missing_rate_count:0,full_name:'Власний запис QA',earned_amount:50,reviewed_amount:50,state:'reviewed',reviewed_by:'other',revision:2}
    ];
    const sb={async rpc(name,params){
      window.observed.push({name,params});
      if(name!=='sbuild_payroll_review_sheet')throw Error('Unexpected write in presentation-only test');
      return {data:{duty:'approver',items},error:null};
    }};
    const panel=document.querySelector('#weeklyPayrollReview');
    mountPayrollReview(sb,panel,()=>({active:true,actor:'actor',project:'p',week:'2026-11-23'}));
    panel.open=true;
  },{dictionary,review});
  const panel=page.locator('#weeklyPayrollReview');
  const other=panel.locator('article').filter({hasText:'Працівник QA'});
  const own=panel.locator('article').filter({hasText:'Власний запис QA'});
  await other.getByRole('textbox',{name:'Примітка до рішення'}).fill('Чернетка QA');
  const amount=(await other.locator('strong').innerText()).match(/215,45\s*грн/)[0];
  await page.locator('[data-app-language]').selectOption('en');
  assert.equal(await other.getByRole('textbox',{name:'Decision note'}).inputValue(),'Чернетка QA');
  assert.equal(await other.getByRole('button',{name:'Approve',exact:true}).getAttribute('value'),'approve');
  assert.equal(await other.getByRole('button',{name:'Return to accountant'}).getAttribute('value'),'return');
  assert.ok((await other.locator('strong').innerText()).includes(amount));
  assert.match(await other.locator('strong').innerText(),/Reviewed by accountant/);
  const mixed=panel.locator('article').filter({hasText:'Mixed QA'});
  assert.equal(await mixed.locator('button[value=approve]').count(),0);
  assert.doesNotMatch(await mixed.locator('strong').innerText(),/215/);
  assert.equal(await own.getByRole('button').count(),0);
  assert.equal(await panel.getByRole('button',{name:'Change permission'}).count(),0);
  assert.equal(await other.locator('form').evaluate(x=>x.scrollWidth===x.clientWidth),true);
  await page.locator('[data-app-language]').selectOption('ru');
  assert.equal(await other.getByRole('textbox',{name:'Примечание к решению'}).inputValue(),'Чернетка QA');
  assert.deepEqual(await page.evaluate(()=>window.observed),[
    {name:'sbuild_payroll_review_sheet',params:{p_project_id:'p',p_week_start:'2026-11-23'}}
  ]);
 }finally{await browser.close();}
});
