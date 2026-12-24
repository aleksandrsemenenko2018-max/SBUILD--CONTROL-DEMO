const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {join}=require('node:path');
const {test}=require('node:test');
const {launchBrowser}=require('./browser-fixture.cjs');

test('reinspection labels translate while preserving notes, evidence scope and reviewer restrictions',async()=>{
 const root=join(__dirname,'..'),app=await readFile(join(root,'app.html'),'utf8');
 const encode=text=>'data:text/javascript;base64,'+Buffer.from(text).toString('base64');
 const file=name=>readFile(join(root,'modules',name),'utf8');
 const lang=encode(await file('app-language.js'));
 const guidance=encode((await file('defect-guidance.js')).replace('./app-language.js',lang));
 const defects=encode((await file('quality-defects.js')).replace('./app-language.js',lang).replace('./defect-guidance.js',guidance));
 const a=app.indexOf('<details id="qualityDefects"'),b=app.indexOf('<section id="controlFinanceSection"',a);
 assert.ok(a>=0&&b>a);
 const browser=await launchBrowser();
 try{
  const page=await browser.newPage({viewport:{width:360,height:800}});
  const css=app.split('\n').filter(line=>line.startsWith('#qualityDefects ')).join('\n');
  await page.setContent('<!doctype html><html><head><style>'+css+'</style></head><body>'+
   '<select data-app-language><option value="uk">Українська</option><option value="en">English</option><option value="ru">Русский</option></select>'+
   app.slice(a,b)+'</body></html>');
  await page.evaluate(async ({lang,defects})=>{
   const {mountAppLanguage}=await import(lang);mountAppLanguage({storage:null});
   const {mountQualityDefects}=await import(defects);
   const panel=document.querySelector('#qualityDefects');
   const rows={
    sbuild_quality_defects:[
     {id:'d1',title:'Дефект QA',status:'remediated',assigned_to:'other',zone_id:'z',report_id:'r'},
     {id:'d2',title:'Власна робота QA',status:'remediated',assigned_to:'a',zone_id:'z'}],
    sbuild_zones:[{id:'z',name:'Зона QA'}],sbuild_work_reports:[{id:'r',zone_id:'z',description:'Звіт QA'}],
    sbuild_quality_defect_events:[{created_at:'2026-11-23T08:00Z',new_status:'remediated',note:'Фактична примітка QA'}]
   };
   window.calls=[];
   const db={from(name){
    const params=[];window.calls.push({name,params});
    return { select(){return this},eq(k,v){params.push([k,v]);return this},neq(){return this},order(){return this},limit(){return this},
     then(resolve){return Promise.resolve({data:rows[name],error:null}).then(resolve);}};
   },async rpc(name){
    if(name!=='sbuild_work_assignment_roster')throw Error('Unexpected write');
    return{data:[],error:null};
   }};
   mountQualityDefects(db,panel).setScope('a','p','owner');
   panel.open=true;
  },{lang,defects});
  const panel=page.locator('#qualityDefects'),row=panel.locator('article').filter({hasText:'Дефект QA'}),
   own=panel.locator('article').filter({hasText:'Власна робота QA'});
  await row.getByLabel('Прийняти виправлення').fill('Чернетка рішення QA');
  await row.getByText('Історія порушення',{exact:true}).click();
  await row.getByText(/Фактична примітка QA/).waitFor();
  const requests=await page.evaluate(()=>window.calls);
  await page.locator('[data-app-language]').selectOption('en');
  assert.match(await row.innerText(),/Дефект QA · Awaiting inspection.*Зона QA · Звіт QA.*Awaiting inspection · Фактична примітка QA/s);
  assert.equal(await row.getByLabel('Accept repair').inputValue(),'Чернетка рішення QA');
  assert.equal(await own.getByRole('button',{name:'Accept repair'}).count(),0);
  await page.locator('[data-app-language]').selectOption('ru');
  assert.equal(await row.getByLabel('Принять исправление').inputValue(),'Чернетка рішення QA');
  assert.deepEqual(await page.evaluate(()=>window.calls),requests);
  assert.deepEqual(requests.find(({name})=>name==='sbuild_quality_defect_events').params,[['defect_id','d1']]);
 }finally{await browser.close();}
});
