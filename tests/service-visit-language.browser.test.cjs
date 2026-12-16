const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { test } = require('node:test');
const { launchBrowser } = require('./browser-fixture.cjs');

test('service visit labels and states localize without changing the visit inputs or route', async () => {
  const root=join(__dirname,'..');
  const app=await readFile(join(root,'app.html'),'utf8');
  const encode=text=>'data:text/javascript;base64,'+Buffer.from(text).toString('base64');
  const lang=encode(await readFile(join(root,'modules/app-language.js'),'utf8'));
  const stubs=encode(`
    const controller=()=>({setScope(){},reset(){},suspend(){},refresh(){}});
    export const mountUrgentServiceRequest=controller;
    export const mountServiceNightIntervals=controller;
    export const mountServiceVisitRates=controller;
  `);
  const service=encode((await readFile(join(root,'modules/service-visits.js'),'utf8'))
    .replace('./app-language.js',lang)
    .replace('./urgent-service-requests.js',stubs)
    .replace('./service-night-intervals.js',stubs)
    .replace('./service-visit-rates.js',stubs));
  const start=app.indexOf('<details id="sbuildServiceVisits"');
  const end=app.indexOf('<details id="sbuildOperations"',start);
  assert.ok(start>=0 && end>start);
  const browser=await launchBrowser();
  try {
    const page=await browser.newPage({viewport:{width:360,height:800}});
    const css=app.split('\n').filter(line=>line.startsWith('#sbuildServiceVisits')).join('\n');
    await page.setContent('<!doctype html><html><head><style>.hidden{display:none!important}'+css+
      '</style></head><body><select data-app-language><option value="uk">Українська</option>'+
      '<option value="en">English</option><option value="ru">Русский</option></select>'+
      app.slice(start,end)+'</body></html>');
    await page.evaluate(async ({lang,service})=>{
      const {mountAppLanguage}=await import(lang);mountAppLanguage({storage:null});
      const {mountServiceVisits}=await import(service);
      const result=data=>({data,error:null});
      const visits=[];
      window.syntheticCalls=[];
      Object.defineProperty(crypto,'randomUUID',{configurable:true,value:()=> '00000000-0000-4000-8000-000000000089'});
      const sb={from(table){
        return {
          select(){return table==='sbuild_service_projects'?Promise.resolve(result([{project_id:'p'}])):this},
          eq(){return this},order(){return this},limit(){return Promise.resolve(result(visits.slice()))},
        };
      },rpc(name,params){
        if(name==='sbuild_work_assignment_roster')return Promise.resolve(result([{user_id:'s',full_name:'Майстер QA'}]));
        window.syntheticCalls.push({name,params});
        visits.push({id:params.p_visit_id,title:params.p_title,specialist_id:params.p_specialist_id,scheduled_on:params.p_scheduled_on,status:'scheduled'});
        return Promise.resolve(result(params.p_visit_id));
      }};
      const panel=document.querySelector('#sbuildServiceVisits');
      mountServiceVisits({sb,panel,getState:()=>({user:{id:'owner'},profile:{active:true,role:'owner'},projects:[{id:'p',name:'Об’єкт QA'}]})});
      panel.open=true;
    },{lang,service});
    const panel=page.locator('#sbuildServiceVisits');
    const locale=page.locator('[data-app-language]');
    const form=panel.locator('form');
    await form.getByRole('textbox',{name:'Причина виїзду'}).fill('Огляд QA');
    await form.getByRole('combobox',{name:'Спеціаліст'}).selectOption('s');
    await form.getByLabel('Дата виїзду').fill('2027-01-04');
    await locale.selectOption('en');
    assert.equal(await form.getByRole('textbox',{name:'Reason for visit'}).inputValue(),'Огляд QA');
    assert.equal(await form.getByRole('combobox',{name:'Specialist'}).inputValue(),'s');
    assert.equal(await form.getByLabel('Visit date').inputValue(),'2027-01-04');
    assert.equal(await form.evaluate(x=>x.scrollWidth===x.clientWidth),true);
    assert.equal(await panel.locator('select[name=service_project] option:checked').textContent(),'Об’єкт QA · Service');
    await form.getByRole('button',{name:'Schedule visit'}).click();
    const list=panel.locator('[data-service-visits]');
    await list.getByText('Scheduled',{exact:true}).waitFor();
    await locale.selectOption('ru');
    assert.match(await list.innerText(),/Огляд QA.*Майстер QA.*Запланировано/s);
    assert.equal(await list.getByRole('button',{name:'Отметить выполненным'}).count(),1);
    assert.deepEqual(await page.evaluate(()=>window.syntheticCalls),[{name:'sbuild_schedule_service_visit',params:{
      p_project_id:'p',p_specialist_id:'s',p_title:'Огляд QA',p_scheduled_on:'2027-01-04',
      p_visit_id:'00000000-0000-4000-8000-000000000089'
    }}]);
  } finally { await browser.close(); }
});
