import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

test('an approved estimate XLSX export keeps its keyboard trigger reachable without duplicate packing',async()=>{
  const source=readFileSync(new URL('../modules/pdf-estimate-ui.js',import.meta.url),'utf8')
    .match(/^for \(const \[id, audience\] of \[\['exportPdfWorkerXlsx'.*?^\}/ms)?.[0];
  assert.ok(source);
  const document={activeElement:null};
  const control=()=>({attrs:new Map(),focus(){document.activeElement=this;},
    get disabled(){return Boolean(this.inactive);},
    set disabled(v){this.inactive=v;if(v&&document.activeElement===this)document.activeElement=null;},
    setAttribute(key,value){this.attrs.set(key,value);},removeAttribute(key){this.attrs.delete(key);},
    addEventListener(_name,run){this.click=run;},
  });
  const worker=control(), customer=control(), other=control();
  document.getElementById=id=>id==='exportPdfWorkerXlsx'?worker:customer;
  const status={}, rows=Array.from({length:120},(_,i)=>({label:'Synthetic '+i,approved:true}));
  const data=[['Позиція'],...rows.map(r=>[r.label])];
  const calls=[], downloads=[];
  let accept, reject;
  const spreadsheetBlob=(...args)=>{calls.push(args);return new Promise((resolve,rejecter)=>{accept=resolve;reject=rejecter;});};
  new Function('document','status','rows','buildReviewedEstimate','estimateRows','estimateWorkbookWidths',
    'spreadsheetBlob','downloadSpreadsheet','statusUi','const selection=7;\n'+source)(
    document,status,rows,input=>input,()=>data,()=>[48],spreadsheetBlob,
    (...args)=>downloads.push(args),()=>({
      plain(node,message){node.message=message;},text(node,key,params){Object.assign(node,{key,params});},
    }));
  worker.focus();
  const first=worker.click();
  assert.equal(document.activeElement,worker);
  assert.equal(worker.attrs.get('aria-disabled'),'true');
  await worker.click();
  assert.equal(calls.length,1);
  reject(Error('Synthetic worksheet packing failure'));
  await first;
  assert.equal(document.activeElement,worker);
  assert.equal(worker.attrs.has('aria-disabled'),false);
  assert.equal(status.message,'Synthetic worksheet packing failure');
  assert.equal(downloads.length,0);
  const retry=worker.click();
  other.focus();
  const file={kind:'synthetic-xlsx'};
  accept(file);
  await retry;
  assert.equal(document.activeElement,other);
  assert.equal(worker.attrs.has('aria-disabled'),false);
  assert.deepEqual(calls,[[data,[],{columnWidths:[48]}],[data,[],{columnWidths:[48]}]]);
  assert.deepEqual(downloads,[[file,'sbuild-estimate-worker']]);
  assert.equal(status.key,'exported');
  assert.deepEqual(status.params,{count:120});
});
