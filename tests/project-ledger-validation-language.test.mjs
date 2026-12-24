import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {mountAppLanguage,translateAppText} from '../modules/app-language.js';
const file=readFileSync(new URL('../modules/project-finance-ledger.js',import.meta.url),'utf8');
const source=file.slice(file.indexOf('  form.onsubmit = event => {'),file.indexOf('  for (const input of [form.elements.kind,'));
const parser=file.slice(file.indexOf('export function parseLedgerAmount('),file.indexOf('export function ledgerTotals(')).replace('export function','function');
test('ledger form validation repaints and focuses without changing inputs or sending a write',()=>{
 const attrs=new Map(),status={childElementCount:0,textContent:'',setAttribute:(k,v)=>attrs.set(k,v),getAttribute:k=>attrs.get(k)??null,removeAttribute:k=>attrs.delete(k)};
 const doc={documentElement:{},addEventListener(){},querySelectorAll:s=>s==='[data-i18n]'&&attrs.has('data-i18n')?[status]:[]};
 const lang=mountAppLanguage({document:doc,storage:null});
 const values={kind:'customer_payment',description:' ',amount:'12.345',occurredOn:'2026-12-01'};
 let focused=0;
 const form={elements:{description:{focus(){focused++;}}}};
 const writes=[];
 runInNewContext(parser+source,{
  form,fieldset:{disabled:false},FormData:class{get(k){return values[k];}},
  kindLabels:new Map([['customer_payment','payment']]),fxCodes:new Set(['USD']),paymentCurrency:{value:'UAH'},
  selectedFx:new Map(),quoteSelect:{value:''},currentProject:'project-qa',
  status,local:(node,k)=>lang.setText(node,'ledgerEntry.'+k),plain:(node,v)=>lang.setPlainText(node,v),
  translateAppText,save:input=>writes.push(input)
 });
 const submit=()=>form.onsubmit({preventDefault(){}});
 submit();assert.equal(focused,1);assert.equal(status.textContent,'Додайте опис операції.');
 lang.setLanguage('en');assert.equal(status.textContent,'Add a transaction description.');
 assert.equal(values.amount,'12.345');values.description='QA description';submit();
 assert.equal(status.textContent,'Enter the amount in UAH, with up to two decimal places.');
 lang.setLanguage('ru');assert.equal(status.textContent,'Укажите сумму в гривнах, до двух знаков после запятой.');
 values.amount='12,50';submit();
 assert.deepEqual(JSON.parse(JSON.stringify(writes)),[{p_project_id:'project-qa',p_kind:'customer_payment',p_amount_cents:1250,p_occurred_on:'2026-12-01',p_description:'QA description',p_reverses_entry_id:null}]);
});
