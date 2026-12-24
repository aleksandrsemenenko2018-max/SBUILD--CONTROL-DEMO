import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mountAppLanguage } from '../modules/app-language.js';
import { materialBudgetStatus } from '../modules/material-budget-status.js';

const app=readFileSync(new URL('../app.html',import.meta.url),'utf8');
test('material finance messages switch language, preserve values and clear stale error bindings',()=>{
 const nodes=[];
 class Node{
  constructor(){this.attrs=new Map();this.children=[];this.value='';this._text='';this.style={};this.classList={add(){},remove(){}};nodes.push(this)}
  get childElementCount(){return this.children.length}
  get textContent(){return this._text+this.children.map(x=>x.textContent).join('')}
  set textContent(x){this._text=String(x);this.children=[]}
  append(x){this.children.push(x)}
  replaceChildren(){this.children=[];this._text=''}
  getAttribute(k){return this.attrs.get(k)??null}
  setAttribute(k,v){this.attrs.set(k,v)}
  removeAttribute(k){this.attrs.delete(k)}
 }
 const map=Object.fromEntries(['matProject','matExpenses','matBudgetStatus'].map(id=>[id,new Node()]));
 map.matProject.value='P';
 const document={documentElement:{},querySelectorAll(s){return s==='[data-i18n]'?nodes.filter(n=>n.attrs.has('data-i18n')):[]},createElement(){return new Node()},addEventListener(){},removeEventListener(){}};
 const e=id=>map[id],i18n=mountAppLanguage({document,storage:null});
 const user={id:'owner'};let allowed=true;
 const a=app.indexOf('function renderMaterialExpenseRows('),b=app.indexOf('async function load(refreshCustodyPanel=true)',a);
 const render=new Function('e','user','hasPrivateExpenseAccess','document','i18n',app.slice(a,b)+'\nreturn renderMaterialExpenseRows;')(e,user,()=>allowed,document,i18n);
 const start=app.indexOf(' const budgetStatus=e("matBudgetStatus");'),end=app.indexOf(' renderMaterialExpenseRows(expenses,pid,actor);',start);
 const status=new Function('e','i18n','materialBudgetStatus','budget','expenses',app.slice(start,end)).bind(null,e,i18n,materialBudgetStatus);
 const failed={error:{message:'exact server error'}},known={data:{total_amount:'12.50',items:[{incurred_on:'2026-12-01',description:'raw test',amount:'12.50'}]}};
 render(failed,'P','owner');status({},failed);i18n.setLanguage('en');
 assert.equal(map.matExpenses.textContent,'Expenses unavailable: exact server error');
 assert.equal(map.matBudgetStatus.textContent,'Actual expenses unavailable');
 status(failed,known);assert.equal(map.matBudgetStatus.textContent,'Budget unavailable');
 status({data:{budget_amount:'bad'}},known);assert.equal(map.matBudgetStatus.textContent,'Could not reconcile budget amounts');
 render(known,'P','owner');status({data:{budget_amount:'12.00'}},known);
 i18n.setLanguage('ru');
 assert.equal(map.matExpenses.textContent,'Итого: 12.50 грн2026-12-01 · raw test · 12.50 грн');
 assert.equal(map.matBudgetStatus.textContent,'Лимит: 12.00 грн · Факт: 12.50 грн · Перерасход 0.50 грн');
 assert.equal(map.matBudgetStatus.style.color,'#ff9d8c');
 allowed=false;render(failed,'P','owner');assert.equal(map.matExpenses.textContent,'Итого: 12.50 грн2026-12-01 · raw test · 12.50 грн');
});
