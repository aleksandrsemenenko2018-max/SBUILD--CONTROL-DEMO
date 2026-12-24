const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {join}=require('node:path');
const {test}=require('node:test');
const {launchBrowser}=require('./browser-fixture.cjs');
const moduleUrl=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
test('thickness locale preserves measured quantity, source and outside-tolerance status',async()=>{
 const [src,language]=await Promise.all([readFile(join(__dirname,'../modules/checklist-thickness.js'),'utf8'),readFile(join(__dirname,'../modules/app-language.js'),'utf8')]);const languageUrl=moduleUrl(language),url=moduleUrl(src.replace("'./app-language.js'",JSON.stringify(languageUrl)));
 const browser=await launchBrowser();try{const page=await browser.newPage();await page.setContent('<main></main>');
 await page.evaluate(async({url,languageUrl})=>{
  const {mountAppLanguage}=await import(languageUrl),{mountChecklistThickness}=await import(url);
  const i18n=mountAppLanguage({document,storage:null});window.setLocale=code=>i18n.setLanguage(code);window.calls=[];let latest={measured_mm:21};
  const db={from(table){return {select(){return this;},eq(){return this;},order(){return this;},limit(){return this;},async maybeSingle(){return {data:table.endsWith('_rules')?{min_mm:10,max_mm:18,project_reference:'QA: джерело'}:latest};}};},rpc(name,args){window.calls.push([name,args]);latest={measured_mm:args.p_measured_mm};return Promise.resolve({data:false});}};
  mountChecklistThickness(db,document.querySelector('main'),{checklist:{id:'check',status:'active'},items:[{text:'Крок А'}],canEdit:true,canManage:false,isCurrent:()=>true});document.querySelector('details').open=true;
 },{url,languageUrl});
 const measurement=page.locator('input[name=measured]');await measurement.fill('19.125');await page.evaluate(()=>window.setLocale('en'));
 await page.getByText('Latest reading: 21 mm · outside tolerance',{exact:true}).waitFor();assert.equal(await measurement.inputValue(),'19.125');
 await page.getByRole('button',{name:'Record reading'}).click();await page.getByText('The reading outside tolerance was saved. The step cannot be completed yet.').waitFor();
 await page.evaluate(()=>window.setLocale('ru'));await page.getByText('Замер вне допуска сохранён. Шаг пока нельзя завершить.').waitFor();await page.getByText('Допуск: 10–18 мм · QA: джерело',{exact:true}).waitFor();
 assert.deepEqual(await page.evaluate(()=>window.calls),[['sbuild_record_checklist_thickness',{p_checklist_id:'check',p_step_number:1,p_measured_mm:19.125}]]);
 }finally{await browser.close();}
});
