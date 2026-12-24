import assert from 'node:assert/strict';
import test from 'node:test';
import {mountAppLanguage} from '../modules/app-language.js';
import {mountClientReportPayments} from '../modules/client-report-payments.js';
import {mountClientReportExpenseEvidence} from '../modules/client-report-expense-evidence.js';

function fixture(){
  const nodes=[];
  class Element {
    constructor(){this.ownerDocument=doc;this.children=[];this.events={};this.attrs=new Map();this.value='';this.textContent='';}
    get childElementCount(){return this.children.length;}
    get length(){return this.children.length;}
    getAttribute(k){return this.attrs.get(k)??null;}
    setAttribute(k,v){this.attrs.set(k,v);}
    removeAttribute(k){this.attrs.delete(k);}
    append(...children){this.children.push(...children);}
    replaceChildren(...children){this.children=children;}
    addEventListener(k,f){this.events[k]=f;}
    fire(k){return this.events[k]({preventDefault(){}});}
  }
  const doc={documentElement:{},addEventListener(){},createElement(){const n=new Element();nodes.push(n);return n;},
    querySelectorAll(s){return nodes.filter(n=>s.startsWith('[data-')&&n.getAttribute(s.slice(1,-1))!==null);}};
  return {doc,lang:mountAppLanguage({document:doc,storage:null}),node:()=>doc.createElement()};
}
const tick=()=>new Promise(r=>setImmediate(r));
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');

test('payments reversal feedback repaints without duplicate reads and clears obsolete text',async()=>{
  const {node,lang}=fixture(),panel=node(),form=node(),picker=node(),confirm=node(),status=node(),list=node();
  panel.open=true;panel.querySelector=s=>({'form':form,'[role=status]':status,'ul':list})[s];
  form.elements={payment:picker,confirm};form.reset=()=>{picker.value='';confirm.checked=false;};
  const scope={actor:id(1),p_project_id:id(2),p_start:'2026-01-01',p_end:'2026-01-07'};
  let resolveRead,reads=0;
  const sb={rpc(name,args){assert.equal(name,'sbuild_client_report_payments');reads++;return new Promise(r=>resolveRead=r);},
    from(){return {select(){return this;},eq(){return this;},order(){return this;},limit(){return {data:[]};}};}};
  const ui=mountClientReportPayments({sb,panel,getScope:()=>scope});
  const first=panel.fire('toggle');resolveRead({data:[{payment_id:id(3),occurred_on:'2026-01-02',amount_cents:8500}]});await first;
  const amount=list.children[0].textContent;lang.setLanguage('en');assert.equal(list.children[0].textContent,amount);assert.equal(reads,1);
  ui.invalidateReversal(id(2));assert.equal(status.textContent,'Refreshing payments after reversal…');
  lang.setLanguage('ru');assert.equal(status.textContent,'Обновляем оплаты после сторно…');assert.equal(reads,2);
  resolveRead({data:[]});await tick();assert.equal(status.textContent,'К отчёту пока не привязаны оплаты.');
  ui.reset();lang.setLanguage('uk');assert.equal(status.textContent,'');assert.equal(reads,2);
});

test('expense receipt-link labels and choice prompts repaint without changing selected identity or input',async()=>{
  const {node,lang}=fixture(),host=node(),scope={actor:id(1),projectId:id(2),start:'2026-01-01',end:'2026-01-07',reportId:id(3)};
  let reads=0;
  const data={...scope,status:'available',expenses:[{expenseId:id(4),description:'QA expense',actualCents:'9000',incurredOn:'2026-01-02',hasReceipt:false,sourceVersion:'version'}],
    charges:[{chargeId:id(5),description:'QA charge',chargeCents:'12000'}],approved:[]};
  const sb={rpc(name){assert.equal(name,'sbuild_client_report_expense_evidence_context');reads++;return Promise.resolve({data});}};
  const ui=mountClientReportExpenseEvidence({sb,host,getScope:()=>scope,operationId:()=>id(6)});
  ui.show(scope);const box=host.children[0],[title,status,reload,,form]=box.children;
  reload.fire('click');await tick();
  const [expense,charge,currency,reason,confirmation,submit]=form.children;
  expense.children[1].value=id(4);charge.children[1].value=id(5);currency.children[1].value='UAH';
  reason.children[1].value='QA reason';confirmation.children[1].checked=true;
  const rawText=expense.children[1].children[1].textContent;
  lang.setLanguage('en');
  assert.equal(title.textContent,'Expense confirmation: one receipt, one row');
  assert.equal(expense.children[0].textContent,'Expense: actual amount');
  assert.equal(expense.children[1].children[0].textContent,'Choose an expense');
  assert.equal(expense.children[1].children[1].textContent,rawText);
  assert.equal(status.textContent,'Amounts and payments do not change.');
  assert.equal(submit.textContent,'Confirm expense and link');
  lang.setLanguage('ru');assert.equal(reason.children[1].value,'QA reason');
  assert.deepEqual([expense.children[1].value,charge.children[1].value,currency.children[1].value,confirmation.children[1].checked],[id(4),id(5),'UAH',true]);
  assert.equal(reads,1);ui.reset();lang.setLanguage('uk');assert.equal(status.textContent,'');
});
