import { mountAppLanguage } from '../modules/app-language.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountReportEvidencePreflight } from '../modules/report-evidence-preflight.js';

function element() {
  return { children:[], textContent:'', handlers:{}, setAttribute(){},
    addEventListener(type, callback){ this.handlers[type]=callback; },
    append(...nodes){ this.children.push(...nodes); },
    replaceChildren(...nodes){ this.textContent=''; this.children=nodes; } };
}
async function evidence(facts) {
  const saved=globalThis.document;
  globalThis.document={createElement:element};
  try {
    const parent=element();
    mountReportEvidencePreflight({rpc:async()=>({data:[facts],error:null})},parent,
      {id:'report', project_id:'project'},()=>true);
    const panel=parent.children[0];
    panel.open=true;
    await panel.handlers.toggle();
    return panel.children[1];
  } finally { globalThis.document=saved; }
}
test('preflight rejects approved checklists when the report has no linked checklist', async () => {
  const facts={has_linked_checklist:false,linked_checklists_approved:true,
    has_registered_work_photo:false,has_unresolved_linked_defect:false};
  const contradiction=await evidence(facts);
  assert.match(contradiction.textContent,/недоступна/);
  assert.equal(contradiction.children.length,0);
  const valid=await evidence({...facts,linked_checklists_approved:false});
  assert.match(valid.children[0].children[1].textContent,/ — ні$/);
});

test('rendered report evidence changes language without rechecking or losing the result', async () => {
  const nodes=[];
  const doc={documentElement:{},addEventListener(){},createElement(){
    const node=element(), attrs=new Map();
    Object.defineProperty(node,'childElementCount',{get:()=>node.children.length});
    node.setAttribute=(key,value)=>attrs.set(key,value);
    node.getAttribute=key=>attrs.get(key)??null;
    node.removeAttribute=key=>attrs.delete(key);
    nodes.push(node);
    return node;
  },querySelectorAll:selector=>nodes.filter(node=>node.getAttribute(selector.slice(1,-1))!==null)};
  const saved=globalThis.document;
  globalThis.document=doc;
  try {
    const i18n=mountAppLanguage({document:doc,storage:null});
    const parent=element();
    let reads=0;
    mountReportEvidencePreflight({async rpc(){reads++;return {data:[{has_linked_checklist:true,
      linked_checklists_approved:false,has_registered_work_photo:true,has_unresolved_linked_defect:false}]};}},
      parent,{id:'report',project_id:'project'},()=>true);
    const [panel]=parent.children;
    panel.open=true;
    await panel.handlers.toggle();
    const [heading,result]=panel.children;
    const [list]=result.children;
    for (const [language,title,first,last] of [
      ['uk','Комплектність доказів','Пов’язаний чекліст — так','Є невиправлений пов’язаний дефект — ні'],
      ['ru','Комплектность доказательств','Связанный чек-лист — да','Есть связанный неустранённый дефект — нет'],
      ['en','Completeness of evidence','Linked checklist — yes','Unresolved linked defect exists — no']
    ]) {
      i18n.setLanguage(language);
      assert.equal(heading.textContent,title);
      assert.equal(list.children[0].textContent,first);
      assert.equal(list.children[3].textContent,last);
      assert.equal(result.children[0],list);
    }
    assert.equal(reads,1);
  } finally { globalThis.document=saved; }
});
