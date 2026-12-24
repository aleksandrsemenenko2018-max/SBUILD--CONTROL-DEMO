import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mountAppLanguage} from '../modules/app-language.js';
import {mountMaterialEstimateLink} from '../modules/material-estimate-link.js';

test('linked material purchase limit follows language without changing entered amount, reason or RPC scope', async t => {
  const elements=[];
  const doc={documentElement:{},addEventListener(){},
    querySelectorAll(selector){return selector==='[data-i18n]'?elements.filter(e=>e.getAttribute('data-i18n')):[];},
    createElement(tag){
      const attrs=new Map();
      const node={tag,ownerDocument:doc,children:[],dataset:{},textContent:'',value:'',
        append(...children){this.children.push(...children);},replaceChildren(...children){this.children=children;},
        setAttribute(k,v){attrs.set(k,v);},getAttribute(k){return attrs.get(k);},removeAttribute(k){attrs.delete(k);}};
      elements.push(node);return node;
    }};
  const language=mountAppLanguage({document:doc,storage:null});
  const row=doc.createElement('article'), calls=[];
  const db={from(table){
    return {select(){return this;},eq(){return this;},order(){return this;},
      async maybeSingle(){return {data:{estimate_item_id:'estimate-id'}};},
      async limit(){assert.equal(table,'sbuild_material_estimate_movement_history');return {data:[]};}};
  },async rpc(name,params,options){
    calls.push({name,params,options});
    if(name==='sbuild_material_estimate_purchase_budget')return {data:null};
    if(name==='sbuild_material_estimate_consumption_warning')return {data:[]};
    assert.equal(name,'sbuild_set_material_estimate_purchase_budget');
    return {data:params.p_operation_id};
  }};
  mountMaterialEstimateLink(db,row,{project:'project-id',request:'request-id',isCurrent:()=>true});
  const panel=row.children[0];panel.open=true;await panel.ontoggle();
  for(let i=0;i<8;i++)await Promise.resolve();
  const budget=panel.children[2].children.find(e=>e.tag==='fieldset');
  const [title,check,result]=budget.children;
  await check.onclick();
  const [amountLabel,reasonLabel,confirm,notice]=result.children;
  const amount=amountLabel.children.find(e=>e.tag==='input');
  const reason=reasonLabel.children.find(e=>e.tag==='input');
  const caption=e=>e.children.find(x=>x.tag==='span')?.textContent??e.textContent;
  amount.value='12,34';reason.value='Literal {name} <note>';
  const before=calls.length;
  for(const [locale,labels] of [
    ['ru',['Лимит закупки по позиции, грн','Проверить денежный лимит','Согласованная сумма закупки, грн','Основание лимита','Подтвердить денежный лимит']],
    ['en',['Purchase limit for estimate item, UAH','Check purchase limit','Approved purchase amount, UAH','Reason for limit','Confirm purchase limit']],
    ['uk',['Ліміт закупівлі за рядком, грн','Перевірити грошовий ліміт','Погоджена сума закупівлі, грн','Підстава ліміту','Підтвердити грошовий ліміт']],
  ]){
    language.setLanguage(locale);
    assert.deepEqual([title.textContent,check.textContent,caption(amountLabel),caption(reasonLabel),confirm.textContent],labels);
    assert.equal(amount.value,'12,34');assert.equal(reason.value,'Literal {name} <note>');
  }
  assert.equal(calls.length,before);
  amount.value='12,345';
  await confirm.onclick();
  language.setLanguage('en');
  assert.equal(notice.textContent,'Enter the exact amount and reason.');
  assert.equal(amount.value,'12,345');assert.equal(calls.length,before);
  amount.value='12,34';
  const originalWindow=globalThis.window;
  globalThis.window={confirm(message){assert.equal(message,'Set a purchase limit for future purchases against this estimate item?');return true;}};
  t.after(()=>{if(originalWindow===undefined)delete globalThis.window;else globalThis.window=originalWindow;});
  await confirm.onclick();
  const saved=calls.at(-1);
  assert.equal(saved.name,'sbuild_set_material_estimate_purchase_budget');
  assert.equal(saved.params.p_project_id,'project-id');assert.equal(saved.params.p_request_id,'request-id');
  assert.equal(saved.params.p_ceiling_cents,'1234');assert.equal(saved.params.p_reason,'Literal {name} <note>');
  assert.equal(calls.length,before+1);
  assert.equal(result.children[0].textContent,'Purchase limit recorded.');
  language.setLanguage('ru');
  assert.equal(result.children[0].textContent,'Лимит закупки зафиксирован.');
});
