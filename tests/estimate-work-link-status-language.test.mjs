import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { mountAppLanguage, localizedUi } from '../modules/app-language.js';

const moduleSource=readFileSync(new URL('../modules/estimate-import-panel.js',import.meta.url),'utf8');
const start=moduleSource.indexOf("  linkWork?.addEventListener('click',");
const end=moduleSource.indexOf('\n  controls();\n  return { sync };',start);
test('estimate work mapping localizes loading, mismatch, and confirmed version with no requests on language change', async()=>{
  const attributes=new Map();
  const status={setAttribute:(k,v)=>attributes.set(k,v), getAttribute:k=>attributes.get(k),
    removeAttribute:k=>attributes.delete(k)};
  const doc={documentElement:{},addEventListener(){},querySelectorAll:s=>s==='[data-i18n]'&&attributes.has('data-i18n')?[status]:[]};
  const language=mountAppLanguage({document:doc,storage:null});
  assert.ok(start>=0&&end>start);
  const active={id:'i',version:4};
  const linkWork={disabled:false,addEventListener(_,cb){this.click=cb;}};
  const calls=[];
  let action, reply;
  const run=f=>action=f('p',()=>true);
  const db={rpc(name,args){calls.push([name,args]);return new Promise(resolve=>{reply=resolve;});}};
  const ui=()=>localizedUi(doc,'estimateVersion');
  new Function('active','linkWork','db','run','ui','linkWorkRows','linkWorkStatus',
    'let linkWorkVersion;\n'+moduleSource.slice(start,end))(active,linkWork,db,run,ui,{replaceChildren(){}},status);
  linkWork.click();
  language.setLanguage('en');assert.equal(status.textContent,'Finding matching approved items…');
  assert.equal(calls.length,1);
  reply({data:{project_id:'other',import_id:'i',version:4,rows:[]}});await action;
  assert.equal(status.textContent,'Could not read the items in the approved version.');
  language.setLanguage('ru');assert.equal(status.textContent,'Не удалось прочитать состав согласованной версии.');
  assert.equal(calls.length,1);
  linkWork.click();
  reply({data:{project_id:'p',import_id:'i',version:4,approved_at:'2026-12-01',rows:[]}});await action;
  language.setLanguage('uk');assert.match(status.textContent,/^Збережена версія 4\./u);
  language.setLanguage('en');assert.equal(status.textContent,'Saved version 4. Matching does not create new limits or transfer rates.');
  assert.deepEqual(calls,Array.from({length:2},()=>['sbuild_review_approved_import_work_link',
    {p_project_id:'p',p_import_id:'i',p_version:4}]));
});
