import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

test('opening a chosen estimate version keeps keyboard focus on the now-enabled opener without changing the snapshot', async () => {
  const exact=readFileSync(new URL('../modules/estimate-import-panel.js',import.meta.url),'utf8')
    .replace(/^import \{[\s\S]*?from '\.\/estimate-import-api\.js';\s*/u,'')
    .replace(/^export /gm,'');
  const doc={activeElement:null};
  const make=()=>({
    value:'',dataset:{},attrs:new Map(),handlers:{},
    get disabled(){return Boolean(this.inactive);},
    set disabled(value){this.inactive=value;if(value&&doc.activeElement===this)doc.activeElement=null;},
    addEventListener(event,handler){this.handlers[event]=handler;},
    replaceChildren(...options){this.value=options[0]?.value??'';},
    setAttribute(key,value){this.attrs.set(key,value);},
    removeAttribute(key){this.attrs.delete(key);},
    focus(){doc.activeElement=this;},
  });
  const names=['project','import','version','title','new','open','save'];
  const nodes=new Map(names.map(name=>['[data-estimate-'+name+']',make()]));
  const [project,drafts,version,title,,open,save]=names.map(name=>nodes.get('[data-estimate-'+name+']'));
  const status=make();
  nodes.set('[role=status]',status);
  const panel={ownerDocument:doc,querySelector:sel=>nodes.get(sel)};
  const getState=()=>({ user:{id:'owner'},profile:{role:'owner',active:true},projects:[{id:'P',name:'Synthetic'}] });
  let rows=[{label:'Locally reviewed',approved:true}];
  const editor={rows:()=>rows,clear(){rows=[];},replace(next){rows=[...next];}};
  const read=[];
  let release;
  const api={
    Option:function(_label,value){this.value=value;},
    window:{confirm:()=>true},
    listEstimateImports:async()=>[{project_id:'P',import_id:'D',title:'Versioned',version:3}],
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
});
