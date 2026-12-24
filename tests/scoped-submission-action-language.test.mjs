import assert from 'node:assert/strict';import test from 'node:test';import {mountAppLanguage} from '../modules/app-language.js';import {mountReportCreationPermission} from '../modules/project-report-creation-permission.js';
test('material and issue submission action labels match their unchanged capability',async t=>{
 const previous=globalThis.Option;t.after(()=>{if(previous===undefined)delete globalThis.Option;else globalThis.Option=previous});
 for(const [cap,blocked,en,ru] of [['material_request',false,'Restrict material request submission','Ограничить подачу заявок на материалы'],['material_request',true,'Remove material request restriction','Снять ограничение подачи заявок на материалы'],['project_issue',false,'Restrict issue submission','Ограничить подачу проблем'],['project_issue',true,'Remove issue restriction','Снять ограничение подачи проблем'],[null,false,'Restrict report submission','Ограничить подачу'],[null,true,'Remove restriction','Снять ограничение']]){
  const all=[];function element(value=''){const n={value,textContent:'',children:[],attrs:{},getAttribute(k){return this.attrs[k]},setAttribute(k,v){this.attrs[k]=v},removeAttribute(k){delete this.attrs[k]},replaceChildren(...c){this.children=c;this.value=c[0]?.value??''},add(c){this.children.push(c)},get childElementCount(){return this.children.length}};all.push(n);return n}
  globalThis.Option=class{constructor(t,v){return Object.assign(element(v),{textContent:t,text:t})}};
  const doc={documentElement:{},querySelectorAll(s){return s==='[data-i18n]'?all.filter(n=>n.attrs['data-i18n']):[]},addEventListener(){},removeEventListener(){}};
  const i18n=mountAppLanguage({document:doc,storage:null}),project=element(),person=element(),reason=element(),submit=element(),status=element();
  const form={elements:{project,person,reason},querySelector:()=>submit,reset(){project.value=person.value=reason.value=''}},panel={open:false,ownerDocument:doc,querySelector:s=>s==='form'?form:status};
  const expectedName=cap===null?'sbuild_work_report_creation_candidates':'sbuild_project_submission_candidates';
  const reads=[],db={rpc:async(name,args)=>{assert.equal(name,expectedName);reads.push([name,args]);return {data:[{member_id:'w',full_name:'Synthetic',blocked}]}}};
  const behavior=cap===null?{}:{candidates:'sbuild_project_submission_candidates',save:'sbuild_set_project_submission_block',args:{p_capability:cap}};
  const api=mountReportCreationPermission(db,panel,()=>({actor:'owner',projects:[{id:'p',name:'Project'}]}),behavior);await api.sync();panel.open=true;project.value='p';await api.sync();person.value='w';person.onchange();
  i18n.setLanguage('en');assert.equal(submit.textContent,en);i18n.setLanguage('ru');assert.equal(submit.textContent,ru);assert.equal(project.value,'p');assert.equal(person.value,'w');assert.equal(submit.disabled,false);
  assert.deepEqual(reads,[[expectedName,cap===null?{p_project_id:'p'}:{p_project_id:'p',p_capability:cap}]]);
 }
});
