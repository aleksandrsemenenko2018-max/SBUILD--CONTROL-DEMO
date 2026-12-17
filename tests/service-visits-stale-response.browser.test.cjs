const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { test } = require('node:test');
const { launchBrowser } = require('./browser-fixture.cjs');

test('late service list errors cannot replace the current project feedback', async () => {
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
      window.syntheticCalls=[];
      const sb={from(table){
        let selected;
        return {
          select(){return table==='sbuild_service_projects'?Promise.resolve(result([{project_id:'a'},{project_id:'b'}])):this;},
          eq(key,id){selected=id;return this;},order(){return this;},
          limit(){
            if(selected==='a')return new Promise((_,reject)=>{window.rejectA=()=>reject(Error('Synthetic lost A connection'));});
            if(window.failCurrent) return Promise.reject(Error('Synthetic lost B connection'));
            return Promise.resolve(result([{id:'visit-b',title:'Виїзд B',scheduled_on:'2026-12-17',status:'scheduled'}]));
          }
        };
      },rpc(name){
        if(name==='sbuild_work_assignment_roster')return Promise.resolve(result([{user_id:'worker-b',full_name:'Спеціаліст B'}]));
        window.syntheticCalls.push(name);
        return Promise.resolve(result([]));
      }};
      const panel=document.querySelector('#sbuildServiceVisits');
      mountServiceVisits({sb,panel,getState:()=>({user:{id:'owner'},profile:{active:true,role:'owner'},projects:[{id:'a',name:'Об’єкт A'},{id:'b',name:'Об’єкт B'}]})});
      panel.open=true;
    },{lang,service});
    const panel=page.locator('#sbuildServiceVisits');
    await page.waitForFunction(()=>typeof window.rejectA==='function');
    const selection=panel.locator('select[name=service_project]');
    await selection.selectOption('b');
    await panel.getByText(/Виїзд B/).waitFor();
    const form=panel.locator('form');
    await form.locator('[name=title]').fill('Незаписаний виїзд B');
    await form.locator('[name=specialist]').selectOption('worker-b');
    await page.evaluate(async()=>{
      window.rejectA();
      await new Promise(resolve=>setTimeout(resolve,0));
    });
    assert.equal(await panel.locator('[data-service-status]').textContent(),'');
    assert.equal(await selection.inputValue(),'b');
    assert.equal(await form.locator('[name=title]').inputValue(),'Незаписаний виїзд B');
    assert.equal(await form.locator('[name=specialist]').inputValue(),'worker-b');
    assert.match(await panel.locator('[data-service-visits]').textContent(),/Виїзд B/);
    assert.deepEqual(await page.evaluate(()=>window.syntheticCalls),[]);
    await page.evaluate(()=>{
      window.failCurrent=true;
      document.dispatchEvent(new Event('sbuild:projects-loaded'));
    });
    await panel.locator('[data-service-status]').filter({hasText:/Не вдалося завантажити/}).waitFor();
  } finally {await browser.close();}
});
