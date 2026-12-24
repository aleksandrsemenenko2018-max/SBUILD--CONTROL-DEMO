import test from 'node:test';
import assert from 'node:assert/strict';
import {mountAppLanguage} from '../modules/app-language.js';
import {mountServiceVisitRates} from '../modules/service-visit-rates.js';
import {mountClientPurchasePlanEditor} from '../modules/client-purchase-plan.js';
function fixture(){
 const nodes=new Set();
 const doc={documentElement:{},querySelectorAll(s){return s==='[data-i18n]'?[...nodes].filter(n=>n.getAttribute('data-i18n')):[]},addEventListener(){}};
 function node(){
  const attrs=new Map(),children=[];
  const n={ownerDocument:doc,childElementCount:0,children,value:'',textContent:'',
   setAttribute(k,v){attrs.set(k,v)},getAttribute(k){return attrs.get(k)},removeAttribute(k){attrs.delete(k)},
   append(...items){children.push(...items)},replaceChildren(...items){children.splice(0,children.length,...items);this.value=items[0]?.value??''},addEventListener(){},reset(){}};
  nodes.add(n);return n;
 }
 doc.createElement=()=>node();globalThis.document=doc;
 globalThis.Option=function(t,v){const n=node();n.textContent=t;n.value=v;return n};
 return {node,doc,lang:mountAppLanguage({document:doc,storage:null})};
}
test('rate and completed quote captions switch locale in-place, with actual amounts and raw note intact',async()=>{
 const {node,doc,lang}=fixture(),fields=node(),rate={elements:{currency:node()},reset(){},querySelector:()=>fields},quote={elements:{rate:node()},reset(){}},visit=node(),status=node(),history=node(),recognition=node();
 const panel={ownerDocument:doc,open:false,querySelector:s=>({'[data-service-rate-form]':rate,'[data-service-uah-guide]':node(),'[data-service-quote-form]':quote,'[name="visit"]':visit,'[data-service-quotes]':history,'[data-service-recognition]':recognition,'[role="status"]':status}[s]),addEventListener(){}};
 let reads=0;const amount={currency:'UAH',worker_minor:'26000',client_minor:'44000'};
 const data={sbuild_service_rate_versions:[{id:'rate',version:1,...amount}],sbuild_service_visits:[{id:'visit',status:'completed',title:'Назва',scheduled_on:'2026-12-18'}],sbuild_service_visit_quotes:[{id:'quote',revision:2,note:'Примітка {name}',...amount}],sbuild_service_visit_quote_acceptances:[{quote_id:'quote'}],sbuild_service_visit_recognition:[{quote_id:'quote',...amount}]};
 const ctrl=mountServiceVisitRates({panel,sb:{from(table){reads++;return {select(){return this},eq(){return this},order(){return this},then(a,b){return Promise.resolve({data:data[table]}).then(a,b)}}},rpc(){assert.fail('no write')}}});
 await ctrl.setScope({actor:'owner',projectId:'project',enabled:true,profile:{active:true,role:'owner'}});
 panel.open=true;await ctrl.refresh();visit.value='visit';await ctrl.refresh();quote.elements.rate.value='rate';const calls=reads;
 const historyLabel=history.children[0].children[0],ready=recognition.children[0],option=quote.elements.rate.children[1];
 assert.match(historyLabel.textContent,/Версія 2.*Працівник 260,00 UAH.*Клієнт 440,00 UAH.*Примітка \{name\}.*Погоджено/);
 lang.setLanguage('en');assert.match(option.textContent,/Version 1.*Worker 260,00 UAH.*Customer 440,00 UAH/);
 assert.match(historyLabel.textContent,/Version 2.*Примітка \{name\}.*Approved/);
 assert.match(ready.textContent,/Prepared for accounting/);
 lang.setLanguage('ru');assert.match(historyLabel.textContent,/Версия 2.*Согласовано/);
 assert.equal(visit.value,'visit');assert.equal(quote.elements.rate.value,'rate');assert.equal(reads,calls);
});
test('purchase-plan known fallback follows locale while raw server error and selected plan stay unchanged',async()=>{
 const {node,doc,lang}=fixture(),rows=node(),status=node(),add=node(),submit=node(),fields={description:{value:'Не перекладати'},quantity:{value:'2'},unit:{value:'шт'},planned_on:{value:''}};
 const item=()=>{
  const leaves=['zoneHierarchy.name','materialForms.quantity','materialForms.unit','purchasePlanControls.date','purchasePlanControls.remove'].map(key=>{const leaf=node();leaf.setAttribute('data-i18n',key);return leaf});
  const remove=leaves.at(-1);
  return Object.assign(node(),{querySelector:s=>s==='[data-plan-remove]'?remove:fields[s.slice(6,-1)],querySelectorAll:s=>s==='[data-i18n]'?leaves:[]});
 };
 const template={content:{firstElementChild:{cloneNode:item}}};
 const form={elements:{approved:{checked:true}},reset(){},querySelector:s=>({'[data-plan-rows]':rows,'template':template,'[data-plan-status]':status,'[data-plan-add]':add,'[type=submit]':submit}[s])};
 const panel={ownerDocument:doc,querySelector:()=>form};let calls=0,err=new Error('');
 const context={project:'p'},ctrl=mountClientPurchasePlanEditor(panel,{publish:async(c,items)=>{calls++;assert.equal(c,context);assert.equal(items[0].description,'Не перекладати');throw err},onSaved:()=>assert.fail('not saved')});ctrl.open(context);await form.onsubmit({preventDefault(){}});
 assert.equal(status.textContent,'План закупівель не опубліковано.');
 lang.setLanguage('en');assert.equal(status.textContent,'Purchase plan was not published.');assert.equal(rows.children[0].querySelector('[data-plan-remove]').textContent,'Remove row');
 lang.setLanguage('ru');assert.equal(status.textContent,'План закупок не опубликован.');assert.equal(calls,1);
 err=new Error('raw server text');await form.onsubmit({preventDefault(){}});lang.setLanguage('uk');assert.equal(status.textContent,'raw server text');assert.equal(calls,2);
});
