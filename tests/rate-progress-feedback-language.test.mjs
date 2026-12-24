import assert from 'node:assert/strict';
import test from 'node:test';
import {mountAppLanguage} from '../modules/app-language.js';
import {mountIndividualRate} from '../modules/individual-report-rate.js';
import {renderWorkProgress} from '../modules/work-progress.js';

function fixture(){
 const nodes=[];
 class Element{
  constructor(){this.ownerDocument=doc;this.children=[];this.attrs=new Map();this.value='';this.style={};this.content='';}
  get childElementCount(){return this.children.length;}
  get textContent(){return this.content;}
  set textContent(v){this.content=v;this.children=[];}
  getAttribute(k){return this.attrs.get(k)??null;}
  setAttribute(k,v){this.attrs.set(k,v);}
  removeAttribute(k){this.attrs.delete(k);}
  append(...children){this.children.push(...children);}
  replaceChildren(...children){this.content='';this.children=children;}
 }
 const doc={documentElement:{},addEventListener(){},createElement(){const n=new Element();nodes.push(n);return n;},
 querySelectorAll(s){return nodes.filter(n=>s.startsWith('[data-')&&n.getAttribute(s.slice(1,-1))!==null);}};
 return {doc,lang:mountAppLanguage({document:doc,storage:null}),node:()=>doc.createElement()};
}

test('individual rate locale changes preserve exact entered fields, confirmation and retry operation',async t=>{
 const {node,lang}=fixture(),container=node(),calls=[],confirmations=[];
 const original=globalThis.window;globalThis.window={confirm(message){confirmations.push(message);return true;}};
 t.after(()=>{if(original===undefined)delete globalThis.window;else globalThis.window=original;});
 let reloads=0;
 const db={async rpc(name,data){calls.push([name,data]);return calls.length===1?{error:{message:'lost'}}:{data:data.p_operation_id};}};
 mountIndividualRate({db,container,report:{id:'report-qa',project_id:'project-qa',worker_rate:10},isCurrent:()=>true,reload:()=>{reloads++;}});
 const [summary,form,status]=container.children[0].children,[rateLabel,reasonLabel,save]=form.children;
 const rate=rateLabel.children[1],reason=reasonLabel.children[1],submit=()=>form.onsubmit({preventDefault(){}});
 rate.value='12,50';lang.setLanguage('en');await submit();
 assert.equal(status.textContent,'Enter an amount to two decimal places and a reason.');assert.equal(calls.length,0);
 assert.equal(summary.textContent,'Agree individual rate');assert.equal(save.textContent,'Save rate before approval');
 reason.value='QA причина';await submit();assert.equal(status.textContent,'Could not confirm the record. Retry.');
 lang.setLanguage('ru');assert.equal(rate.value,'12,50');assert.equal(reason.value,'QA причина');
 await submit();assert.deepEqual(calls[0],calls[1]);assert.equal(reloads,1);
 assert.equal(calls[0][1].p_worker_rate,'12.50');assert.equal(calls[0][1].p_expected_rate,10);
 assert.equal(confirmations[0],'Save the rate for this report only, without approval or payment?');
 assert.equal(confirmations[1],'Сохранить расценку только для этого отчёта, без утверждения и выплаты?');
 assert.equal(status.textContent,'Расценка сохранена. Выплата не проведена.');
});

test('work progress translated warnings leave exact numeric formatting, raw names and units unchanged',t=>{
 const {node,doc,lang}=fixture(),output=node(),original=globalThis.document;
 globalThis.document=doc;t.after(()=>{if(original===undefined)delete globalThis.document;else globalThis.document=original;});
 renderWorkProgress(output,[]);
 lang.setLanguage('en');assert.equal(output.textContent,'No estimate items. Matching uses the zone, exact name and unit.');
 renderWorkProgress(output,[
 {description:'QA стіна',unit:'м²',planned_quantity:10,approved_quantity:12},
 {description:'QA додатково',unit:'шт',planned_quantity:0,approved_quantity:3},
 {description:'QA невідомо',unit:'м²',planned_quantity:4,approved_quantity:null},
 ]);
 const [summary,lines]=output.children;
 assert.equal(summary.textContent,'Total (м²) · Total unavailable: not all quantities are confirmed.');
 const [overrun,noPlan,unknown]=lines.children;
 assert.match(overrun.textContent,/^QA стіна · 12\/10 м² · .+ · OVERRUN \+2$/u);
 const raw=overrun.textContent.split(' · OVERRUN')[0];
 assert.equal(noPlan.textContent,'QA додатково · Actual 3 шт · No planned quantity');
 assert.equal(unknown.textContent,'QA невідомо · Quantity unavailable');
 lang.setLanguage('ru');assert.equal(overrun.textContent,raw+' · ПРЕВЫШЕНИЕ +2');assert.equal(overrun.style.color,'#ff9d8c');
 assert.equal(noPlan.textContent,'QA додатково · Факт 3 шт · Без планового объёма');
 assert.equal(output.getAttribute('data-i18n'),null);
});
