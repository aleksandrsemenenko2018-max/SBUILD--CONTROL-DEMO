import test from 'node:test';import assert from 'node:assert/strict';
import {mountAppLanguage} from '../modules/app-language.js';
import {mountReportCreationPermission} from '../modules/project-report-creation-permission.js';
import {mountProjectStaffTitles} from '../modules/project-staff-titles.js';
import {mountStaffGlobalAccess} from '../modules/staff-global-access.js';
const cases=[
 [mountReportCreationPermission,'sbuild_work_report_creation_candidates','sbuild_set_work_report_creation_block',{p_project_id:'synthetic-p',p_member_id:'synthetic-w',p_blocked:false,p_reason:'literal reason'},'Literal UA Name · submission restricted','Restriction updated.','Ограничение обновлено.'],
 [mountProjectStaffTitles,'sbuild_project_staff_titles','sbuild_set_project_staff_title',{p_project_id:'synthetic-p',p_member_id:'synthetic-w',p_title:'Literal replacement',p_reason:'literal reason'},'Literal UA Name','Staff title updated.','Название должности обновлено.'],
 [mountStaffGlobalAccess,'sbuild_staff_access_roster','sbuild_set_staff_active',{p_member_id:'synthetic-w',p_active:true,p_reason:'literal reason'},'Literal UA Name · access disabled','Access restored.','Доступ восстановлен.']
];
for(const [idx,[mount,listRpc,writeRpc,expected,expectedOption,en,ru]] of cases.entries())test(writeRpc+' relocalizes advisory without changing literal identity or payload',async t=>{
 let doc;const all=[],lookup=new Map(),calls=[],confirms=[];
 class N{constructor(){this.ownerDocument=doc;this.attrs=new Map();this.children=[];this.value='';this.textContent='';this.open=false;this.hidden=false;this.disabled=false;all.push(this)}get childElementCount(){return this.children.length}setAttribute(k,v){this.attrs.set(k,v)}getAttribute(k){return this.attrs.get(k)??null}removeAttribute(k){this.attrs.delete(k)}append(...a){this.children.push(...a)}add(a){this.append(a)}replaceChildren(...a){this.children=a;this.value=a[0]?.value??''}reset(){}querySelector(s){return lookup.get(s)}}
 class O extends N{constructor(text,value){super();this.textContent=text;this.value=value}}
 doc={documentElement:new N(),createElement:()=>new N(),querySelectorAll:s=>s.startsWith('[')?all.filter(n=>n.attrs.has(s.slice(1,-1))):[],addEventListener(){}};
 const old=[globalThis.Option,globalThis.window];t.after(()=>{[globalThis.Option,globalThis.window]=old});globalThis.Option=O;globalThis.window={confirm:s=>(confirms.push(s),true)};
 for(const selector of ['form','[role=status]','[data-title-project]','ul','button[type=submit]','button'])lookup.set(selector,new N());
 const panel=new N(),form=lookup.get('form'),pr=lookup.get('[data-title-project]'),person=new N(),reason=new N(),title=new N();form.elements={project:pr,member:person,person,reason,title};
 const row={member_id:'synthetic-w',full_name:'Literal UA Name',blocked:true,active:false,display_title:'Literal job title'};
 const db={rpc:async(name,p)=>{calls.push([name,p]);return name===writeRpc?{data:p.p_operation_id}:{data:[row]}}};
 const language=mountAppLanguage({document:doc,storage:null});const mounted=mount(db,panel,()=>({actor:'synthetic-o',owner:true,projects:[{id:'synthetic-p',name:'Literal Project'}]}));await mounted.sync();panel.open=true;pr.value='synthetic-p';await mounted.sync();person.value='synthetic-w';person.onchange();
 const option=person.children.find(x=>x.value==='synthetic-w');language.setLanguage('en');assert.equal(option.textContent,expectedOption);assert.equal(pr.children.find(x=>x.value==='synthetic-p').textContent,'Literal Project');reason.value='literal reason';if(idx===1)title.value='Literal replacement';await form.onsubmit({preventDefault(){}});
 const status=lookup.get('[role=status]');assert.equal(status.textContent,en);language.setLanguage('ru');assert.equal(status.textContent,ru);assert.equal(person.value,'synthetic-w');assert.deepEqual(calls.map(x=>x[0]),[listRpc,writeRpc,listRpc]);const {p_operation_id,...payload}=calls[1][1];assert.ok(p_operation_id);assert.deepEqual(payload,expected);if(idx===1)assert.equal(lookup.get('ul').children[0].textContent,'Literal UA Name · Literal job title');if(idx===2)assert.deepEqual(confirms,['Restore the worker’s access on all their projects?']);else assert.deepEqual(confirms,[]);
});
