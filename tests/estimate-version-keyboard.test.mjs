import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { getAppLanguage, localizedUi, mountAppLanguage, translateAppText } from '../modules/app-language.js';

test('opening a chosen estimate version keeps keyboard focus on the now-enabled opener without changing the snapshot', async () => {
  const exact=readFileSync(new URL('../modules/estimate-import-panel.js',import.meta.url),'utf8')
    .replace(/^import \{[\s\S]*?from '\.\/estimate-import-api\.js';\s*/u,'')
    .replace(/^import .*$/gm,'')
    .replace(/^export /gm,'');
  const elements=[];
  const doc={activeElement:null,documentElement:{},addEventListener(){},
    querySelectorAll(selector){return selector==='[data-i18n]'?elements.filter(el=>el.attrs.has('data-i18n')):[];}};
  const language=mountAppLanguage({document:doc,storage:null});
  const make=()=>{const node={
    value:'',dataset:{},attrs:new Map(),handlers:{},
    get disabled(){return Boolean(this.inactive);},
    set disabled(value){this.inactive=value;if(value&&doc.activeElement===this)doc.activeElement=null;},
    addEventListener(event,handler){this.handlers[event]=handler;},
    replaceChildren(...options){this.value=options[0]?.value??'';},
    getAttribute(key){return this.attrs.get(key);},
    setAttribute(key,value){this.attrs.set(key,value);},
    removeAttribute(key){this.attrs.delete(key);},
    focus(){doc.activeElement=this;},
  };elements.push(node);return node;};
  const names=['project','import','version','title','new','open','save'];
  const nodes=new Map(names.map(name=>['[data-estimate-'+name+']',make()]));
  const [project,drafts,version,title,,open,save]=names.map(name=>nodes.get('[data-estimate-'+name+']'));
  const status=make();
  nodes.set('[role=status]',status);
  const panel={ownerDocument:doc,querySelector:sel=>nodes.get(sel)};
  const getState=()=>({ user:{id:'owner'},profile:{role:'owner',active:true},projects:[{id:'P',name:'Synthetic'}] });
  let rows=[{label:'Locally reviewed',approved:true}];
  const editor={rows:()=>rows,clear(){rows=[];},replace(next){rows=[...next];}};
  const read=[],writes=[];
  let release, saved=false;
  const api={
    localizedUi, getAppLanguage, translateAppText,
    Option:function(_label,value){this.value=value;},
    window:{confirm:()=>true},
    crypto:{randomUUID:()=> 'synthetic-operation'},
    normalizeEstimateImportRows:values=>values,
    saveEstimateImport:async(_db,args)=>{writes.push(args);saved=true;return {project_id:'P',import_id:'D',version:4};},
    listEstimateImports:async()=>{if(saved)throw Error('synthetic refresh failure');return [{project_id:'P',import_id:'D',title:'Versioned',version:3}];},
    listEstimateImportVersions:async()=>[2,3].map(version=>({project_id:'P',import_id:'D',version})),
    getEstimateImport(_db,ids){read.push(ids);return new Promise(resolve=>{release=resolve;});},
  };
  const mount=new Function(...Object.keys(api),exact+'\nreturn mountEstimateImportPanel;')(...Object.values(api));
  const flush=async()=>{for(let i=0;i<20;i++)await Promise.resolve();};
  const {sync}=mount({db:{},panel,getState,editor});
  sync();
  assert.equal(open.disabled,true);
  project.value='P';
  project.handlers.change();
  await flush();
  drafts.value='D';
  drafts.handlers.change();
  await flush();
  version.value='2';
  version.handlers.change();
  open.focus();
  open.handlers.click();
  assert.equal(open.disabled,false);
  assert.equal(open.attrs.get('aria-disabled'),'true');
  assert.equal(version.disabled,true);
  assert.equal(save.disabled,true);
  open.handlers.click();
  assert.equal(read.length,1);
  const snapshot=Array.from({length:120},(_,i)=>({label:'Saved row '+i,approved:i%2===0}));
  release({project_id:'P',import_id:'D',version:2,title:'Saved v2',rows:snapshot});
  await flush();
  assert.equal(doc.activeElement,open);
  assert.equal(open.attrs.has('aria-disabled'),false);
  assert.equal(version.value,'2');
  assert.equal(title.value,'Saved v2');
  assert.deepEqual(rows,snapshot);
  assert.deepEqual(read,[{projectId:'P',importId:'D',version:2}]);
  version.value='3';
  open.handlers.click();
  const other=make();
  other.focus();
  release({project_id:'P',import_id:'D',version:3,title:'Saved v3',rows:[{label:'Latest',approved:false}]});
  await flush();
  assert.equal(doc.activeElement,other);
  assert.equal(version.value,'3');
  assert.equal(status.textContent,'Відкрито версію 3.');
  language.setLanguage('en');
  assert.equal(status.textContent,'Opened version 3.');
  assert.equal(title.value,'Saved v3');
  assert.equal(read.length,2);
  open.handlers.click();
  release(null);
  await flush();
  assert.equal(status.textContent,'Draft version not found.');
  language.setLanguage('ru');
  assert.equal(status.textContent,'Версия черновика не найдена.');
  assert.equal(title.value,'Saved v3');
  assert.deepEqual(rows,[{label:'Latest',approved:false}]);
  assert.equal(read.length,3);
  title.value='Edited title';
  save.handlers.click();
  await flush();
  assert.equal(status.textContent,'Сохранена версия 4. Не удалось обновить список версий.');
  language.setLanguage('en');
  assert.equal(status.textContent,'Saved version 4. Could not refresh the version list.');
  assert.equal(title.value,'Edited title');
  assert.equal(writes.length,1);
  assert.equal(writes[0].expectedVersion,3);
});
