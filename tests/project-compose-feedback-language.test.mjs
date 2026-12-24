import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {translateAppText} from '../modules/app-language.js';
const app=readFileSync(new URL('../app.html',import.meta.url),'utf8');
function between(start,end){
  const a=app.indexOf(start),b=app.indexOf(end,a);
  assert.ok(a>=0&&b>a,start);return app.slice(a,b);
}
test('project creation and report composition feedback localize without changing inputs or submitting copied data',async()=>{
  const callbacks=[
    between('$("navAdd").onclick=','\n$("login").onsubmit='),
    between('$("projectForm").onsubmit=','\n$("addMeasure").onclick='),
    between('$("addMeasure").onclick=','\nfunction noReportZone('),
    between('async function copyExistingWorkReport(','\nconst reportSubmissionError=')
  ].join('\n');
  let language='en';
  const actor='actor',project='object',report={worker_id:actor,project_id:project,zone_id:'zone',description:'Користувацький опис',quantity:'12.50',unit:'м²',work_date:'2026-12-22'};
  const el={status:{},navAdd:{},projectForm:{},addMeasure:{},reportMeasures:{children:Array(30)},reportProject:{value:'',options:[{value:project}],dispatchEvent(){}},reportForm:{querySelector(){return {options:[{value:'м²'}]};}},reportZone:{options:[{value:'zone'}]}};
  let clicks=0,resets=0,loads=0,writes=[],fills=[],reads=0,errors=[];
  const profile={role:'worker',active:true},user={id:actor},$=id=>el[id];
  const document={querySelector(){return {click(){clicks++;}};}};
  const i18n={setText(node,key,params){node.textContent=translateAppText(language,key,params);}};
  const status=value=>{el.status.textContent=value;};
  const sb={from(table){
    if(table==='sbuild_projects')return {insert:async data=>{writes.push(data);return {};}};
    assert.equal(table,'sbuild_zones');
    return {select(column){assert.equal(column,'id');return this;},eq(column,value){assert.equal(value,column==='project_id'?project:'zone');return this;},async maybeSingle(){reads++;return {data:{id:'zone'}};}};
  }};
  const fakeFormData=class{constructor(form){this.form=form;}get(key){return this.form[key];}};
  const factory=new Function('$','i18n','status','profile','user','document','FormData','sb','err','loadProjects','maxReportMeasures','canReplaceReportFields','reportDraft','pendingReportZones','fillNewReportFields',callbacks+'\nreturn copyExistingWorkReport;');
  const copy=factory($,i18n,status,profile,user,document,fakeFormData,sb,error=>errors.push(error),async()=>loads++,30,()=>true,{revision:1},Promise.resolve(),data=>fills.push(data));
  el.navAdd.onclick();
  assert.equal(el.status.textContent,'Only the director can create a project.');
  assert.equal(clicks,1);assert.equal(writes.length,0);
  profile.role='owner';
  await el.projectForm.onsubmit({preventDefault(){},target:{name:'Об’єкт 1',address:'Адреса 2',reset(){resets++;}}});
  assert.equal(el.status.textContent,'Project created');
  assert.deepEqual(writes,[{name:'Об’єкт 1',address:'Адреса 2',created_by:actor}]);assert.equal(resets,1);assert.equal(loads,1);
  language='ru';el.addMeasure.onclick();
  assert.equal(el.status.textContent,'В отчёте до 30 позиций');assert.equal(el.reportMeasures.children.length,30);
  profile.role='worker';
  await copy(report);
  assert.equal(el.status.textContent,'Скопировано в новый отчёт. Проверьте данные перед отправкой.');
  assert.deepEqual(fills,[{description:report.description,zoneId:'zone',rows:[{quantity:'12.50',unit:'м²'}]}]);
  assert.equal(el.reportProject.value,project);assert.equal(report.work_date,'2026-12-22');assert.equal(reads,1);assert.equal(writes.length,1);
  assert.deepEqual(errors,[]);
});
