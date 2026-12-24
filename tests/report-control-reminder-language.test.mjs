import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {mountAppLanguage} from '../modules/app-language.js';

const app=readFileSync(new URL('../app.html',import.meta.url),'utf8');
function slice(from,to){
  const a=app.indexOf(from),b=app.indexOf(to,a);
  assert.ok(a>=0&&b>a);return app.slice(a,b);
}
function node(tag,text='',attrs=[]){
  const map=new Map(attrs);
  return {tag,textContent:text,children:[],value:'',
    get childElementCount(){return this.children.filter(n=>typeof n==='object').length;},
    getAttribute:k=>map.get(k)??null,setAttribute:(k,v)=>map.set(k,v),
    removeAttribute:k=>map.delete(k),append(...n){this.children.push(...n);},
    replaceChildren(...n){this.children=n;}};
}

test('work report analytics and hidden-photo reminder open action repaint without changing selected values or issuing reads',async()=>{
  const markup=slice('<section id="reports" class="hidden">','<p data-i18n="financeStatic.journalNote">Заносьте погоджені нарахування');
  const staticLeaves=[...markup.matchAll(/<(\w+)\b[^<>]*\bdata-i18n="([^"]+)"[^<>]*>([^<>]*)<\/\1>/gu)]
    .map(m=>node(m[1],m[3],[['data-i18n',m[2]]]));
  const placeholders=[...markup.matchAll(/<input[^<>]*\bplaceholder="([^"]+)"[^<>]*\bdata-i18n-placeholder="([^"]+)"[^<>]*>/gu)]
    .map(m=>node('input','',[['placeholder',m[1]],['data-i18n-placeholder',m[2]]]));
  const list=node('ul'),panel=node('details');
  panel.querySelector=()=>list;
  const all=n=>typeof n==='object'?[n,...n.children.flatMap(all)]:[];
  const doc={documentElement:{},createElement:node,addEventListener(){},
    querySelectorAll:q=>q.startsWith('[data-')?[...staticLeaves,...placeholders,...all(list)].filter(n=>n.getAttribute(q.slice(1,-1))!==null):[]};
  const i18n=mountAppLanguage({document:doc,storage:null});
  const text=key=>staticLeaves.find(n=>n.getAttribute('data-i18n')===key)?.textContent;
  const placeholder=key=>placeholders.find(n=>n.getAttribute('data-i18n-placeholder')===key);
  i18n.setLanguage('en');
  assert.equal(text('reportControlUi.title'),'Work reports');
  assert.equal(text('reportControlUi.refresh'),'Refresh analytics');
  assert.equal(text('reportControlUi.materialLimits'),'Material limits');
  assert.equal(text('reportControlUi.estimatedVolumes'),'Estimated work quantities');
  assert.equal(text('reportControlUi.checklist'),'Quality checklist');
  const material=placeholder('materialForms.material'),quantity=placeholder('reportControlUi.plannedQuantity');
  assert.equal(material.getAttribute('placeholder'),'Material');assert.equal(quantity.getAttribute('placeholder'),'Planned quantity');
  material.value='Суміш QA';quantity.value='12.75';
  const changes=[],requests=[];
  const project=node('select'),report=node('select');project.value='p';report.value='other';
  report.dispatchEvent=event=>changes.push(event.type);
  const fields={hiddenPhotoReminders:panel,photoProject:project,photoReport:report};
  const db={rpc:async(...args)=>{requests.push(args);return {data:[
    {report_id:'r1',message:'Дані сервера QA'},
    {report_id:'unlisted',message:'Не відображати'}]};}};
  const mount=new Function('i18n','document','e','sb','Event',`
    const user={id:'owner'},reports=[{id:'r1',description:'Звіт QA'}];
    let reportRequest=1;
    `+slice('const hiddenPhotoReminders=e("hiddenPhotoReminders");','let reportRequest=0,photoRequest=0;')+`
    return loadHiddenPhotoReminders;
  `)(i18n,doc,id=>fields[id],db,class{constructor(type){this.type=type;}});
  await mount('p','owner',1);
  assert.equal(panel.hidden,false);assert.equal(list.children.length,1);
  const item=list.children[0],button=item.children[1];
  assert.equal(button.textContent,'Open report');
  assert.equal(item.children[0],'Звіт QA · Дані сервера QA ');
  i18n.setLanguage('ru');
  assert.equal(button.textContent,'Открыть отчёт');assert.equal(text('reportControlUi.refresh'),'Обновить аналитику');
  assert.equal(quantity.getAttribute('placeholder'),'Плановое количество');
  i18n.setLanguage('uk');
  assert.equal(button.textContent,'Відкрити звіт');assert.equal(text('reportControlUi.addLimit'),'Додати ліміт');
  assert.equal(material.value,'Суміш QA');assert.equal(quantity.value,'12.75');
  assert.equal(project.value,'p');assert.equal(report.value,'other');assert.deepEqual(changes,[]);
  button.onclick();assert.equal(report.value,'r1');assert.deepEqual(changes,['change']);
  assert.deepEqual(requests,[['sbuild_my_hidden_photo_reminders',{p_project_id:'p'},{get:true}]]);
});
