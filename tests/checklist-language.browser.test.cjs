const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {join}=require('node:path');
const {test}=require('node:test');
const {launchBrowser}=require('./browser-fixture.cjs');

test('checklists and deviations translate without changing the ordered controls or inspection notes',async()=>{
 const root=join(__dirname,'..'),app=await readFile(join(root,'app.html'),'utf8');
 const encode=text=>'data:text/javascript;base64,'+Buffer.from(text).toString('base64');
 const file=name=>readFile(join(root,'modules',name),'utf8');
 const lang=encode(await file('app-language.js'));
 const deviations=encode((await file('quality-deviations.js')).replace('./app-language.js',lang));
 const a=app.indexOf('<form id="controlQualityForm"'),b=app.indexOf('<details id="qualityDefects"',a);
 const start=app.indexOf(' const list=e("controlQuality");'),end=app.indexOf('\n}\ne("controlProject").onchange=',start);
 assert.ok(a>=0&&b>a&&start>=0&&end>start);
 const block=app.slice(start,end);
 const browser=await launchBrowser();
 try{
  const page=await browser.newPage({viewport:{width:360,height:800}});
  await page.setContent('<!doctype html><html><body>'+
   '<select data-app-language><option value="uk">Українська</option><option value="en">English</option><option value="ru">Русский</option></select>'+
   app.slice(a,b)+'</body></html>');
  await page.evaluate(async ({lang,deviations,block})=>{
   const {mountAppLanguage}=await import(lang), i18n=mountAppLanguage({storage:null});
   const {mountQualityDeviations}=await import(deviations);
   const setup=new Function('i18n','mountQualityDeviations',`
    const e=id=>document.getElementById(id),actor='a',pid='p', user={id:'a'},profile={role:'owner',active:true};
    const version=1, analyticsVersion=1, mountChecklistPhotoLinks=()=>{}, mountChecklistPause=()=>{},
     mountChecklistAmbient=()=>{},mountChecklistThickness=()=>{};
    const authEpoch=1,checklistActionStates=new Map();
    const message=document.createElement('p');
    async function load(){throw Error('Unexpected checklist reload');}
    const project=document.createElement('input');project.id='controlProject';project.value='p';document.body.append(project);
    const q={data:[{id:'q',status:'draft',created_by:'a',title:'Огляд QA',report_id:'r',ordered_steps:true,
     items:[{done:false,text:'Основа QA'},{done:false,text:'Покриття QA'}]}]};
    const qualityById=new Map([['r',{status:'submitted',worker_id:'w',description:'Робота QA'}]]);
    window.calls=[];
    const sb={from(name){window.calls.push(name);return {select(){return this},eq(){return this},order(){return this},
     async limit(){return {data:[{id:'d',status:'proposed',description:'Відхилення QA',proposed_by:'w'}],error:null};},
     update(){throw Error('Unexpected write');}};},async rpc(){throw Error('Unexpected write');}};
   `+block);
   setup(i18n,mountQualityDeviations);
  },{lang,deviations,block});
  const card=page.locator('#controlQuality .item'), form=page.locator('#controlQualityForm');
  await form.getByLabel('Спеціальність').selectOption('waterproofing');
  await form.getByLabel('Назва перевірки').fill('Чернетка QA');
  await card.getByRole('checkbox',{name:'Основа QA'}).check();
  await card.getByText('Відхилення від технології',{exact:true}).click();
  await card.getByLabel('Причина рішення').fill('Примітка QA');
  const requests=await page.evaluate(()=>window.calls);
  await page.locator('[data-app-language]').selectOption('en');
  assert.equal(await form.getByLabel('Trade').inputValue(),'waterproofing');
  assert.equal(await form.getByLabel('Inspection title').inputValue(),'Чернетка QA');
  assert.equal(await card.getByRole('checkbox',{name:'Основа QA'}).isChecked(),true);
  assert.equal(await card.getByRole('button',{name:'Submit checklist'}).isDisabled(),true);
  assert.equal(await card.getByLabel('Reason for decision').inputValue(),'Примітка QA');
  assert.match(await card.innerText(),/Огляд QA · Draft.*Відхилення QA · Under review/s);
  await page.locator('[data-app-language]').selectOption('ru');
  assert.equal(await card.getByLabel('Причина решения').inputValue(),'Примітка QA');
  assert.deepEqual(await page.evaluate(()=>window.calls),requests);
  assert.deepEqual(requests,['sbuild_quality_deviation_history']);
 }finally{await browser.close();}
});

test('technology pause instructions translate without changing the step, draft or confirmed deadline',async()=>{
 const root=join(__dirname,'..'), encode=text=>'data:text/javascript;base64,'+Buffer.from(text).toString('base64');
 const lang=encode(await readFile(join(root,'modules','app-language.js'),'utf8'));
 const pause=encode((await readFile(join(root,'modules','checklist-pause.js'),'utf8')).replace('./app-language.js',lang));
 const browser=await launchBrowser();
 try {
  const page=await browser.newPage();
  await page.setContent('<select data-app-language><option value="uk">UA</option><option value="en">EN</option><option value="ru">RU</option></select><main></main>');
  await page.evaluate(async({lang,pause})=>{
    const {mountAppLanguage}=await import(lang);
    const {mountChecklistPause}=await import(pause);
    mountAppLanguage({storage:null});
    window.pauseReads=0;
    const db={from(table){let step; return {
      select(){return this;},eq(key,value){if(key==='step_number')step=value;return this;},
      async maybeSingle(){window.pauseReads++;return {data:step!==2?null:table.endsWith('_rules')?
        {duration_seconds:3600,pause_kind:'drying',project_reference:'QA source'}:{started_at:'2026-12-16T08:00:00Z'}};}
    };},rpc(){throw Error('No writes expected');}};
    mountChecklistPause(db,document.querySelector('main'),{checklist:{id:'check',status:'draft'},
      items:[{text:'Крок А'},{text:'Крок Б'}],canEdit:true,canManage:true,isCurrent:()=>true});
    document.querySelector('details').open=true;
  },{lang,pause});
  await page.getByLabel('Тривалість, секунд').fill('165');
  await page.getByLabel('Джерело тривалості').fill('Проєкт QA');
  await page.locator('[data-app-language]').selectOption('en');
  await page.getByText('Drying and technology pauses',{exact:true}).waitFor({timeout:1500});
  assert.equal(await page.getByLabel('Duration, seconds').inputValue(),'165');
  assert.equal(await page.getByLabel('Duration source').inputValue(),'Проєкт QA');
  assert.equal(await page.getByLabel('Step with a pause').inputValue(),'1');
  assert.equal(await page.evaluate(()=>window.pauseReads),1);
  await page.getByLabel('Step with a pause').selectOption('2');
  const en=page.getByText(/Earliest completion:/);
  assert.match(await en.textContent(),/11:00:00/);
  await page.locator('[data-app-language]').selectOption('ru');
  assert.equal(await page.getByLabel('Шаг с паузой').inputValue(),'2');
  assert.match(await page.getByText(/Самое раннее завершение:/).textContent(),/11:00:00/);
  assert.match(await page.getByText(/QA source/).textContent(),/3600/);
  assert.equal(await page.evaluate(()=>window.pauseReads),3);
 } finally { await browser.close(); }
});
