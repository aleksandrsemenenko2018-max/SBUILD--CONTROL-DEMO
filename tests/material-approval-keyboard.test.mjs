import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

test('a confirmed material request action preserves a keyboard target while the list is redrawn',async()=>{
  const source=readFileSync(new URL('../app.html',import.meta.url),'utf8')
    .match(/^(?: let materialActionPending=false;\n)? for\(const action of \[next,owner.*?^\s*\}\n(?= if\(owner&&\["approved")/ms)?.[0];
  assert.ok(source);
  const document={activeElement:null,createElement:()=>control()};
  const control=()=>({attrs:new Map(),focus(){document.activeElement=this;},
    set disabled(value){this.inactive=value;if(value&&document.activeElement===this)document.activeElement=null;},
    get disabled(){return Boolean(this.inactive);},
    setAttribute(key,value){this.attrs.set(key,value);},removeAttribute(key){this.attrs.delete(key);},
  });
  const status=control(), project={value:'P'}, elsewhere=control();
  const e=id=>id==='matStatus'?status:project;
  const user={id:'owner'}, actor='owner', epoch=3, pid='P';
  const row={buttons:[],append(button){this.buttons.push(button);},querySelectorAll(){return this.buttons;}};
  const calls=[];
  let release, redraws=0;
  const sb={from(table){const call={table,filters:[]};calls.push(call);return{
    update(value){call.value=value;return this;},eq(key,val){call.filters.push([key,val]);return this;},
    select(){return this;},maybeSingle(){return new Promise(resolve=>{release=resolve;});},
  };}};
  const load=async()=>{redraws++;if(row.buttons.includes(document.activeElement))document.activeElement=null;row.buttons=[];};
  const mount=q=>new Function('document','sb','e','user','actor','epoch','authEpoch','pid','line','owner','next','q','writeMaterialStatus','load',source)(
    document,sb,e,user,actor,epoch,epoch,pid,row,true,'approved',q,message=>{status.textContent=message;},load);
  mount({id:'shipment-99',status:'requested'});
  let [approve,reject]=row.buttons;
  approve.focus();
  const first=approve.onclick();
  assert.equal(document.activeElement,approve);
  assert.equal(approve.attrs.get('aria-disabled'),'true');
  assert.equal(reject.disabled,true);
  await reject.onclick();
  assert.equal(calls.length,1);
  release({data:{id:'shipment-99'}});
  await first;
  assert.equal(document.activeElement,status);
  assert.equal(status.tabIndex,-1);
  assert.equal(status.textContent,'Оновлено');
  assert.equal(project.value,'P');
  assert.equal(redraws,1);
  assert.deepEqual(calls[0],{table:'sbuild_material_requests',filters:[['id','shipment-99'],['status','requested']],value:{status:'approved'}});
  mount({id:'shipment-98',status:'requested'});
  [approve]=row.buttons;
  approve.focus();
  const next=approve.onclick();
  elsewhere.focus();
  release({data:{id:'shipment-98'}});
  await next;
  assert.equal(document.activeElement,elsewhere);
  assert.equal(redraws,2);
  mount({id:'shipment-97',status:'requested'});
  [approve]=row.buttons;
  approve.focus();
  const rejected=approve.onclick();
  release({error:{message:'Synthetic failure'}});
  await rejected;
  assert.equal(document.activeElement,approve);
  assert.equal(status.textContent,'Synthetic failure');
  assert.equal(approve.attrs.has('aria-disabled'),false);
  assert.equal(redraws,2);
});
