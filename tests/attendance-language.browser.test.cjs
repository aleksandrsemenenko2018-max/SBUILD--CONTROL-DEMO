const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { test } = require('node:test');
const { launchBrowser } = require('./browser-fixture.cjs');

test('attendance tables have localized captions and weekdays without changing recorded counts or notes',async()=>{
 const root=join(__dirname,'..'),app=await readFile(join(root,'app.html'),'utf8');
 const encode=value=>'data:text/javascript;base64,'+Buffer.from(value).toString('base64');
 const dictionary=encode(await readFile(join(root,'modules/app-language.js'),'utf8'));
 const review=encode('export const mountPayrollReview=()=>({reset(){},refreshIfOpen(){}});');
 const source=(await readFile(join(root,'modules/timekeeping-payroll.js'),'utf8'))
   .replace('./app-language.js',dictionary).replace('./payroll-review-ui.js',review);
 const panel=app.match(/<details id="sbuildAttendance"[^>]*>[\s\S]*?<\/details>/)?.[0];
 assert.ok(panel);
 const browser=await launchBrowser();
 try{
  const page=await browser.newPage({viewport:{width:360,height:800}});
  const css=app.split('\n').filter(line=>line.startsWith('#attendanceSummary')).join('\n');
  const picker='<select data-app-language><option value="uk">Українська</option><option value="en">English</option><option value="ru">Русский</option></select>';
  await page.setContent('<!doctype html><html><head><style>.hidden{display:none!important}'+css+'</style></head><body>'+picker+panel+'</body></html>');
  await page.evaluate(async ({dictionary,module})=>{
    const {mountAppLanguage}=await import(dictionary);mountAppLanguage({storage:null});
    const {mountAttendance}=await import(module);
    const panel=document.querySelector('#sbuildAttendance');
    const rows=[
      {worker_id:'w',work_date:'2026-11-23',present:true,day_off:false,notes:'Примітка QA'},
      {worker_id:'w',work_date:'2026-11-24',present:false,day_off:false,notes:''},
      {worker_id:'w',work_date:'2026-11-25',present:false,day_off:true,notes:''}
    ];
    window.synth=[];
    const sb={
      from(name){return{
        select(fields){window.synth.push({name,fields});return this},
        eq(){return this},gte(){return this},lt(){return this},order(){return Promise.resolve({error:null,data:rows})}
      }},
      async rpc(name){window.synth.push({name});return {error:null,data:[{user_id:'w',full_name:'Працівник QA'}]}}
    };
    const state={user:{id:'o'},profile:{active:true,role:'owner'},projects:[{id:'p',name:'Об’єкт QA'}]};
    mountAttendance({sb,panel,getState:()=>state});
    panel.querySelector('#attendanceWeek').value='2026-11-23';
    panel.open=true;
  },{dictionary,module:encode(source)});
  const totals=page.getByRole('table',{name:'Підсумок відвідуваності'});
  await totals.waitFor();
  const count=await totals.locator('tbody td').allTextContents();
  assert.deepEqual(count,['Працівник QA','1','1','1']);
  const region=page.getByRole('region',{name:'Таблиці відвідуваності'});
  await region.focus();await region.press('ArrowRight');
  assert.ok(await region.evaluate(x=>x.scrollLeft>0));
  await page.locator('[data-app-language]').selectOption('en');
  const english=page.getByRole('table',{name:'Attendance totals'});
  assert.deepEqual(await english.locator('tbody td').allTextContents(),count);
  const days=page.getByRole('table',{name:'Daily attendance records'});
  assert.match(await days.locator('tbody').innerText(),/Present.*Примітка QA.*Absent.*Day off/s);
  assert.equal(await page.locator('#attendancePresent option[value=day_off]').textContent(),'Day off');
  const calls=await page.evaluate(()=>window.synth);
  assert.ok(calls.some(x=>x.name==='sbuild_attendance_daily'&&x.fields.endsWith(',day_off')));
  assert.ok(calls.some(x=>x.name==='sbuild_work_assignment_roster'));
  assert.ok(calls.every(x=>['sbuild_attendance_daily','sbuild_work_assignment_roster'].includes(x.name)));
 } finally{await browser.close();}
});
