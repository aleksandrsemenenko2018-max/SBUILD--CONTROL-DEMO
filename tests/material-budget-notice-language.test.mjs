import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mountAppLanguage } from '../modules/app-language.js';
import { materialBudgetStatus } from '../modules/material-budget-status.js';
const app=readFileSync(new URL('../app.html',import.meta.url),'utf8');
test('localized budget notice preserves exact amount strings and existing levels',()=>{
 const nodes=[];
 class Node{
  constructor(){this.attrs=new Map();this.children=[];this._text='';this.style={};nodes.push(this)}
  get childElementCount(){return this.children.length}
  get textContent(){return this._text+this.children.map(x=>x.textContent).join('')}
  set textContent(x){this._text=String(x);this.children=[]}
  append(x){this.children.push(x)}
  getAttribute(k){return this.attrs.get(k)??null}
  setAttribute(k,v){this.attrs.set(k,v)}
  removeAttribute(k){this.attrs.delete(k)}
 }
 const document={documentElement:{},querySelectorAll(s){return s==='[data-i18n]'?nodes.filter(n=>n.attrs.has('data-i18n')):[]},createElement(){return new Node()},addEventListener(){},removeEventListener(){}};
 const i18n=mountAppLanguage({document,storage:null});
 const budgetStatus=new Node();
 const e=()=>budgetStatus;
 const start=app.indexOf(' const budgetStatus=e("matBudgetStatus");'),end=app.indexOf(' renderMaterialExpenseRows(expenses,pid,actor);',start);
 const render=new Function('e','i18n','materialBudgetStatus','budget','expenses',app.slice(start,end)).bind(null,e,i18n,materialBudgetStatus);
 const show=(spent,budget)=>render({data:{budget_amount:budget}},{data:{total_amount:spent}});
 show('14.95','15.00');
 assert.equal(budgetStatus.textContent,materialBudgetStatus('14.95','15.00').text);
 assert.equal(budgetStatus.style.color,'#ffd789');
 i18n.setLanguage('en');
 assert.equal(budgetStatus.textContent,'Limit: 15.00 UAH · Actual: 14.95 UAH · 90% of the limit reached · Remaining 0.05 UAH');
 show('15.03','15.00');
 assert.equal(budgetStatus.textContent,'Limit: 15.00 UAH · Actual: 15.03 UAH · Overrun 0.03 UAH');
 assert.equal(budgetStatus.style.color,'#ff9d8c');
 show('7.81',null);
 assert.equal(budgetStatus.textContent,'Expense limit is not set');
 assert.equal(budgetStatus.style.color,'');
 show('0','0');
 i18n.setLanguage('ru');
 assert.equal(budgetStatus.textContent,'Лимит: 0.00 грн · Факт: 0.00 грн · Остаток 0.00 грн');
});
