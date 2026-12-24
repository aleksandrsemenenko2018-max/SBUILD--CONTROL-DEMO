import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { mountReportEvidencePreflight } from '../modules/report-evidence-preflight.js';
const element=()=>({children:[],textContent:'',handlers:{},setAttribute(){},addEventListener(k,fn){this.handlers[k]=fn},append(...nodes){this.children.push(...nodes)},replaceChildren(...nodes){this.textContent='';this.children=nodes}});
test('pending report evidence is not rendered after the current role changes',async()=>{
 const app=await readFile(new URL('../app.html',import.meta.url),'utf8');
 const start=app.indexOf('const canReadEvidence=');
 const end=app.indexOf('\nif(profile?.active',start);assert.ok(start>=0&&end>start);
 const saved=globalThis.document;globalThis.document={createElement:element};
 try{
  const d=element();d.isConnected=true;
  const actor='synthetic-manager', user={id:actor}, profile={active:true,role:'foreman'}, r={id:'synthetic-report',project_id:'synthetic-project',worker_id:'synthetic-worker'},projects=[{id:r.project_id}],manager=true;
  const canRead=Function('d','actor','user','profile','projects','r','manager',app.slice(start,end)+'\nreturn canReadEvidence;')(d,actor,user,profile,projects,r,manager);
  let done,calls=0;
  const sb={rpc(name,args){assert.equal(name,'sbuild_report_evidence_preflight');assert.deepEqual(args,{p_project_id:r.project_id,p_report_id:r.id});calls++;return new Promise(resolve=>done=resolve)}};
  mountReportEvidencePreflight(sb,d,r,canRead);
  const panel=d.children[0];panel.open=true;const pending=panel.handlers.toggle();assert.equal(calls,1);
  profile.role='accountant';done({data:[{has_linked_checklist:true,linked_checklists_approved:true,has_registered_work_photo:true,has_unresolved_linked_defect:false}]});await pending;
  assert.equal(panel.children[1].children.length,0);assert.equal(calls,1);
 }finally{globalThis.document=saved;}
});
