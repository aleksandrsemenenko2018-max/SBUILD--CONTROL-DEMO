import assert from 'node:assert/strict';
import test from 'node:test';
import {mountAppLanguage} from '../modules/app-language.js';
import {mountBrigadePay} from '../modules/brigade-pay.js';
import {mountEstimateFixedWorkerRate} from '../modules/estimate-fixed-worker-rate.js';

function fixture(){
 const nodes=[];
 class Element{
  constructor(){this.ownerDocument=doc;this.children=[];this.events={};this.attrs=new Map();this.value='';this.textContent='';this.style={};this.classList={add(){},remove(){}};}
  get childElementCount(){return this.children.length;}
  getAttribute(k){return this.attrs.get(k)??null;}
  setAttribute(k,v){this.attrs.set(k,v);}
  removeAttribute(k){this.attrs.delete(k);}
  append(...children){this.children.push(...children);}
  replaceChildren(...children){this.children=children;this.textContent='';this.value=children[0]?.value??'';}
  addEventListener(k,f){this.events[k]=f;}
  reset(){}
  focus(){}
  checkValidity(){return true;}
 }
 const doc={documentElement:{},addEventListener(){},createElement(){const n=new Element();nodes.push(n);return n;},
 querySelectorAll(s){return nodes.filter(n=>s.startsWith('[data-')&&n.getAttribute(s.slice(1,-1))!==null);}};
 return {doc,lang:mountAppLanguage({document:doc,storage:null}),node:()=>doc.createElement()};
}
const tick=()=>new Promise(r=>setImmediate(r));
test('brigade allocation feedback follows locale, with same raw team, pool, shares and approval payload',async t=>{
 const {doc,node,lang}=fixture(),panel=node(),project=node(),week=node(),form=node(),lead=node(),members=node(),list=node(),message=node(),reload=node();
 const oldDoc=globalThis.document,oldOption=globalThis.Option,oldFormData=globalThis.FormData;
 globalThis.document=doc;globalThis.Option=function(text,value){const n=node();n.textContent=text;n.value=value;return n;};
 let entries=[];globalThis.FormData=function(){return entries;};
 t.after(()=>{for(const [k,v] of Object.entries({document:oldDoc,Option:oldOption,FormData:oldFormData})){if(v===undefined)delete globalThis[k];else globalThis[k]=v;}});
 form.elements={lead_id:lead};panel.querySelector=s=>({'#brigadeProject':project,'#brigadeWeek':week,'#brigadeTeamForm':form,'#brigadeMembers':members,'#brigadePayList':list,'#brigadePayMessage':message,'#brigadePayReload':reload})[s];
 const team={id:'team-qa',name:'Бригада QA',pool_amount:12.34,approved:false,allocations:{},members:[{id:'worker-a',name:'Працівник QA'}],missing_rate_count:0};
 const writes=[];let reads=0;
 const sb={async rpc(name,payload){if(name==='sbuild_brigade_pay_context'){reads++;return {data:[team]};}if(name==='sbuild_work_assignment_roster')return {data:[]};writes.push([name,payload]);return {error:{message:'QA server response'}};}};
 mountBrigadePay({sb,panel,getState:()=>({user:{id:'owner'},profile:{active:true,role:'owner'},projects:[{name:'Об’єкт QA',id:'project'}]})});
 panel.open=true;panel.events.toggle();await tick();
 const card=list.children[0],[title,info,allocation]=card.children,[member,propose,approve]=allocation.children;
 const rawPool=info.textContent.split(' · ')[0].split(': ')[1];
 entries=[['worker-a','10.00']];await allocation.events.submit({preventDefault(){},submitter:approve});
 lang.setLanguage('en');assert.equal(message.textContent,'Shares must equal the team pool.');
 assert.equal(info.textContent,'Team pool: '+rawPool+' · Draft');
 assert.equal(title.textContent,'Бригада QA');assert.equal(allocation.getAttribute('aria-label'),'Allocation · Бригада QA');
 assert.equal(propose.textContent,'Submit allocation');assert.equal(approve.textContent,'Approve allocation');
 assert.equal(writes.length,0);assert.equal(reads,1);
 entries=[['worker-a','12.34']];await allocation.events.submit({preventDefault(){},submitter:approve});
 assert.deepEqual(writes,[['sbuild_save_brigade_pay_split',{p_team_id:'team-qa',p_week_start:week.value,p_allocations:{'worker-a':1234},p_approve:true}]]);
 lang.setLanguage('ru');assert.equal(message.textContent,'QA server response');assert.equal(reads,1);
});
test('fixed-worker rate locale retains exact amount and source scope across retry, including confirmed zero',async()=>{
 const {node,lang}=fixture(),host=node(),state={actor:'owner',role:'owner',project:'p',item:'i'},writes=[];let reads=0;
 const db={async rpc(name,args){if(name==='sbuild_get_estimate_fixed_worker_rate'){reads++;return {data:writes.length===2?0:null};}writes.push([name,args]);return writes.length===1?{error:{message:'lost'}}:{data:args.p_operation_id};}};
 let applied=null;
 const ui=mountEstimateFixedWorkerRate(db,host,()=>state,value=>{applied=value;});
 ui.sync();const panel=host.children[0],[summary,status,content]=panel.children;panel.open=true;panel.ontoggle();await tick();
 const [,amountLabel,reasonLabel,save]=content.children,amount=amountLabel.children[1],reason=reasonLabel.children[1];
 amount.valueAsNumber=0;reason.value='QA reason';
 lang.setLanguage('en');assert.equal(summary.textContent,'Fixed worker rate');assert.equal(save.textContent,'Save fixed rate');
 assert.equal(reason.value,'QA reason');await save.onclick();assert.equal(status.textContent,'Could not save the rate. Check whether the item is approved.');
 lang.setLanguage('ru');assert.equal(amount.valueAsNumber,0);await save.onclick();assert.deepEqual(writes[0],writes[1]);
 assert.equal(writes[0][1].p_worker_rate,0);assert.equal(writes[0][1].p_project_id,'p');assert.equal(writes[0][1].p_estimate_item_id,'i');
 assert.equal(status.textContent,'Расценка сохранена.');assert.equal(content.children[0].textContent,'Действующая расценка: 0 грн за единицу.');
 content.children[1].onclick();assert.equal(applied,0);assert.equal(reads,2);
});
