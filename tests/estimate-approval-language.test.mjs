import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { getAppLanguage, localizedUi, mountAppLanguage, translateAppText } from '../modules/app-language.js';

test('estimate approval messages switch language without approving or losing the current draft',async()=>{
  const exact=readFileSync(new URL('../modules/estimate-import-panel.js',import.meta.url),'utf8')
    .replace(/^import \{[\s\S]*?from '\.\/estimate-import-api\.js';\s*/u,'')
    .replace(/^import .*$/gm,'').replace(/^export /gm,'');
  const nodes=new Map(),elements=[];
  const doc={activeElement:null,documentElement:{},addEventListener(){},
    querySelectorAll(selector){return selector==='[data-i18n]'?elements.filter(el=>el.attrs.has('data-i18n')):[];}};
  const language=mountAppLanguage({document:doc,storage:null});
  const make=()=>{const node={value:'',dataset:{},attrs:new Map(),handlers:{},
    addEventListener(event,handler){this.handlers[event]=handler;},
    replaceChildren(...options){this.value=options[0]?.value??'';},
    getAttribute(key){return this.attrs.get(key);},
    setAttribute(key,value){this.attrs.set(key,value);},
    removeAttribute(key){this.attrs.delete(key);}};elements.push(node);return node;};
  for(const name of ['project','import','version','title','new','open','save','approve','check-approval','approval-status'])
    nodes.set('[data-estimate-'+name+']',make());
  nodes.set('[role=status]',make());
  const control=name=>nodes.get('[data-estimate-'+name+']');
  const panel={ownerDocument:doc,querySelector:selector=>nodes.get(selector)};
  const state={user:{id:'owner'},profile:{active:true,role:'owner'},projects:[{id:'P',name:'Synthetic'}]};
  let rows=[];
  const editor={rows:()=>rows,clear(){rows=[];},replace(values){rows=values;}};
  const reads=[],writes=[],prompts=[];
  let release;
  const db={from(){
    reads.push('approval');
    const q={select(){return this;},eq(){return this;},async maybeSingle(){return {data:null};}};
    return q;
  },rpc(name,args){writes.push([name,args]);return new Promise(resolve=>{release=resolve;});}};
  const deps={getAppLanguage,localizedUi,translateAppText,
    Option:function(_text,value){this.value=value;},crypto:{randomUUID:()=> 'one-operation'},
    window:{confirm(message){prompts.push(message);return true;}},
    listEstimateImports:async()=>[{project_id:'P',import_id:'D',title:'Versioned',version:3}],
    listEstimateImportVersions:async()=>[{project_id:'P',import_id:'D',version:3}],
    getEstimateImport:async()=>({project_id:'P',import_id:'D',title:'Saved custom title',version:3,rows:[{label:'Source text'}]}),
    normalizeEstimateImportRows:values=>values};
  const mount=new Function(...Object.keys(deps),exact+'\nreturn mountEstimateImportPanel;')(...Object.values(deps));
  const flush=async()=>{for(let i=0;i<20;i++)await Promise.resolve();};
  mount({db,panel,getState:()=>state,editor}).sync();
  control('project').value='P'; control('project').handlers.change(); await flush();
  control('import').value='D'; control('import').handlers.change(); await flush();
  control('version').value='3'; control('version').handlers.change();
  control('open').handlers.click(); await flush();
  const status=control('approval-status'),approve=control('approve');
  control('check-approval').handlers.click(); await flush();
  language.setLanguage('en');
  assert.equal(status.textContent,'Version 3 is not approved yet.');
  control('title').value='Unsaved edit';
  approve.handlers.click();
  assert.equal(status.textContent,'Save your edits or reopen the saved version.');
  assert.equal(writes.length,0);
  control('title').value='Saved custom title';
  approve.handlers.click();
  assert.deepEqual(prompts,['Approve saved version 3?']);
  language.setLanguage('ru');
  assert.equal(status.textContent,'Сохраняем согласование…');
  assert.equal(approve.disabled,true);
  assert.equal(writes.length,1);
  release({data:'wrong-ack'}); await flush();
  assert.equal(status.textContent,'Не удалось подтвердить согласование. Проверьте состояние версии.');
  assert.equal(approve.disabled,false);
  approve.handlers.click();
  assert.equal(prompts.length,1);
  assert.deepEqual(writes[1],writes[0]);
  release({data:'one-operation'}); await flush();
  language.setLanguage('uk');
  assert.equal(status.textContent,'Погоджено версію 3.');
  assert.equal(approve.disabled,true);
  assert.equal(control('title').value,'Saved custom title');
  assert.deepEqual(rows,[{label:'Source text'}]);
  assert.equal(reads.length,1);
  assert.equal(writes.length,2);
});
