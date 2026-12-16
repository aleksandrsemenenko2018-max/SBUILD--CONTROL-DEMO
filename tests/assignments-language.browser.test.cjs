const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {join}=require('node:path');
const {test}=require('node:test');
const {launchBrowser}=require('./browser-fixture.cjs');

test('assignment editor and dependency labels localize without changing the draft, predecessor gate or access',async()=>{
 const root=join(__dirname,'..'),app=await readFile(join(root,'app.html'),'utf8');
 const encode=text=>'data:text/javascript;base64,'+Buffer.from(text).toString('base64');
 const read=name=>readFile(join(root,'modules',name),'utf8');
 const lang=encode(await read('app-language.js'));
 const catalog=encode('export const searchWorkCatalog=()=>[]; export const getCatalogWork=()=>null;');
 const assignments=encode((await read('work-assignments.js')).replace('./app-language.js',lang).replace('./work-catalog.js',catalog));
 const start=app.indexOf('<details id="sbuildAssignments"'),end=app.indexOf('<details id="openJobsSettings"',start);
 assert.ok(start>=0&&end>start);
 const css=app.split('\n').filter(line=>line.startsWith('#sbuildAssignments')).join('\n');
 const browser=await launchBrowser();
 try{
  const page=await browser.newPage({viewport:{width:360,height:800}});
  await page.setContent('<!doctype html><html><head><style>.hidden{display:none!important}'+css+'</style></head><body>'+
   '<select data-app-language><option value="uk">Українська</option><option value="en">English</option><option value="ru">Русский</option></select>'+
   app.slice(start,end)+'</body></html>');
  await page.evaluate(async ({lang,assignments})=>{
   const {mountAppLanguage}=await import(lang);mountAppLanguage({storage:null});
   const {mountWorkAssignments}=await import(assignments);
   const panel=document.querySelector('#sbuildAssignments');
   const base={zone_id:'z',project_id:'p',status:'assigned',assigned_to:'w',due_on:'2026-11-23'};
   const records=[{...base,id:'first',title:'Основа QA',status:'in_progress'},
    {...base,id:'next',title:'Шпаклювання QA',priority:'urgent',predecessor_assignment_id:'first'}];
   window.calls=[];window.role='owner';
   const sb={from(name){
    window.calls.push(name);
    const data=name==='sbuild_work_assignments'?records:name==='sbuild_zones'?[{id:'z',name:'Кімната QA'}]:[];
    return {select(){return this},eq(){return this},order(){return this},limit(){return this},
     then(resolve){return Promise.resolve({data,error:null}).then(resolve);},
     update(){throw Error('Unexpected write');},insert(){throw Error('Unexpected write');}};
   },async rpc(name){
    window.calls.push(name);
    if(name!=='sbuild_work_assignment_roster')throw Error('Unexpected RPC');
    return{data:[{user_id:'w',full_name:'Працівник QA'}],error:null};
   }};
   mountWorkAssignments({sb,panel,getState:()=>({user:{id:window.role==='owner'?'a':'w'},
    profile:{active:true,role:window.role},projects:[{id:'p',name:'Об’єкт QA'}]}),prepareReport:()=>{throw Error('Unexpected report');}});
   panel.open=true;
  },{lang,assignments});
  const form=page.locator('#assignmentForm'),locale=page.locator('[data-app-language]');
  const row=page.locator('article').filter({hasText:'Шпаклювання QA'});
  await form.getByLabel('Назва роботи').fill('Чернетка QA');
  await form.getByLabel('Технологія виконання роботи').fill('Власний текст QA');
  await form.getByLabel('Зона').selectOption('z');
  await form.getByLabel('Виконавець').selectOption('w');
  await form.getByLabel('Попереднє завдання').selectOption('first');
  await form.getByLabel('Строк виконання').fill('2026-11-25');
  const reads=await page.evaluate(()=>window.calls);
  await locale.selectOption('en');
  assert.equal(await form.getByLabel('Work title').inputValue(),'Чернетка QA');
  assert.equal(await form.getByLabel('Work instructions').inputValue(),'Власний текст QA');
  assert.equal(await form.getByLabel('Predecessor').inputValue(),'first');
  assert.equal(await form.getByLabel('Due date').inputValue(),'2026-11-25');
  assert.match(await row.innerText(),/Urgent · Кімната QA · Assigned.*Predecessor: Основа QA · Awaiting final approval/s);
  assert.deepEqual(await page.evaluate(()=>window.calls),reads);
  await page.evaluate(()=>{window.role='worker';document.querySelector('#assignmentReload').click();});
  await row.getByRole('button',{name:'Start work'}).waitFor();
  assert.equal(await row.getByRole('button',{name:'Start work'}).isDisabled(),true);
  await locale.selectOption('ru');
  assert.equal(await row.getByRole('button',{name:'Начать работу'}).isDisabled(),true);
  assert.equal(await form.isVisible(),false);
  assert.equal(await row.getByRole('combobox',{name:'Предыдущее задание'}).count(),0);
 }finally{await browser.close();}
});
