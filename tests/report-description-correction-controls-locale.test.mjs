import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mountAppLanguage} from '../modules/app-language.js';
import {mountReportDescriptionCorrections} from '../modules/work-report-description-corrections.js';

test('description correction controls and open review badges follow language without changing draft or reading again', async () => {
  const elements=[];
  const doc={documentElement:{},addEventListener(){},
    querySelectorAll(selector){return selector==='[data-i18n]'?elements.filter(e=>e.getAttribute('data-i18n')):[];},
    createElement(tag){
      const attrs=new Map();
      const node={tag,ownerDocument:doc,children:[],textContent:'',value:'',
        append(...children){this.children.push(...children);},replaceChildren(){this.children=[];},
        setAttribute(k,v){attrs.set(k,v);},getAttribute(k){return attrs.get(k);},removeAttribute(k){attrs.delete(k);}};
      elements.push(node);return node;
    }};
  const language=mountAppLanguage({document:doc,storage:null});
  const row=doc.createElement('article');
  const proposed={id:'c1',status:'proposed',original_description:'Dev {name}',replacement_description:'New <literal>',reason:'Mixed текст',proposed_by:'other'};
  const accepted={...proposed,id:'c2',status:'accepted'};
  let reads=0,writes=0;
  const query={select(){return this;},eq(){return this;},order(){return this;},async limit(){reads++;return {data:[proposed,accepted]};}};
  mountReportDescriptionCorrections({from:()=>query,rpc(){writes++;}},row,{id:'r',project_id:'p'},{current:()=>true,author:true,owner:true,actor:'reviewer'});
  const panel=row.children[0];panel.open=true;await panel.ontoggle();
  const [summary,,list]=panel.children;
  const [first,second,author]=list.children;
  const [reviewReason,approve,returnButton]=first.children.at(-1).children;
  const [replacement,reason,submit]=author.children;
  reviewReason.children[0].value='Reviewer {name}';
  replacement.children[0].value='New draft <literal>';
  reason.children[0].value='Reason текст';
  for (const [locale,labels] of [
    ['uk',['Виправлення опису','На розгляді','Погоджено','Погодити опис','Повернути виправлення','Подати виправлення опису']],
    ['ru',['Исправление описания','На рассмотрении','Согласовано','Согласовать описание','Вернуть исправление','Подать исправление описания']],
    ['en',['Description correction','Under review','Approved','Approve description','Return correction','Submit description correction']],
  ]) {
    language.setLanguage(locale);
    assert.deepEqual([summary,first.children[0],second.children[0],approve,returnButton,submit].map(e=>e.textContent),labels);
    assert.deepEqual([reviewReason,replacement,reason].map(e=>e.children[0].value),['Reviewer {name}','New draft <literal>','Reason текст']);
    assert.equal(first.children[1].textContent,'Початковий опис: Dev {name}');
    assert.equal(first.children[2].textContent,'Запропонований опис: New <literal>');
    assert.equal(approve.value,'accepted');
    assert.equal(returnButton.value,'returned');
  }
  assert.equal(reads,1);assert.equal(writes,0);
});
