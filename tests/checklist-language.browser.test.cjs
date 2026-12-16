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
    const project=document.createElement('input');project.id='controlProject';project.value='p';document.body.append(project);
    const q={data:[{id:'q',status:'draft',created_by:'a',title:'Огляд QA',report_id:'r',ordered_steps:true,
     items:[{done:false,text:'Основа QA'},{done:false,text:'Покриття QA'}]}]};
    const qualityById=new Map([['r',{status:'submitted',worker_id:'w',description:'Робота QA'}]]);
    window.calls=[];
    const sb={from(name){window.calls.push(name);return {select(){return this},eq(){return this},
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
