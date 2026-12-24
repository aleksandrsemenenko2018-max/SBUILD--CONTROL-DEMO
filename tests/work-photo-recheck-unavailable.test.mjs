import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mountWorkPhotoRechecks } from '../modules/work-photo-rechecks.js';

test('an optional manual retake distinguishes unavailable lookup from confirmed empty', async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const el = () => ({
    children:[], append(...items) { this.children.push(...items); },
    replaceChildren(...items) { this.children = items; },
    setAttribute() {}, getAttribute() { return null; },
    addEventListener() {}, querySelector() { return el(); },
  });
  const manager=el(), queue=el();
  const doc={getElementById:id=>id==='workPhotoRecheckManager'?manager:queue, createElement:el};
  queue.ownerDocument=doc;
  Object.defineProperty(globalThis,'document',{configurable:true,value:doc});
  try {
    let failed=true, selected='report-a', resolveRead;
    const reads=[];
    const sb={
      from(table) {
        assert.equal(table,'sbuild_work_photo_rechecks');
        const query={select:()=>query,eq(key,value){reads.push([key,value]);return query;},
          async maybeSingle(){
            if (failed==='delayed') return new Promise(resolve=>{resolveRead=resolve;});
            return {data:null,error:failed?Error('synthetic unavailable'):null};
          }};
        return query;
      },
      rpc(){assert.fail('Reading manual photo status must not write');},
    };
    const check=mountWorkPhotoRechecks(sb,()=>({id:'qa-owner',role:'owner'}),()=>selected,
      ()=>assert.fail('No usable proof to open'),()=>assert.fail('No write to refresh'));
    await check.loadManager({id:'report-a',status:'submitted'},false);
    assert.equal(manager.hidden,false);
    assert.equal(manager.children.length,2);
    assert.equal(manager.children[1].textContent,'Не вдалося завантажити повторну перевірку.');
    failed=false;
    await check.loadManager({id:'report-a',status:'submitted'},false);
    assert.equal(manager.hidden,true);
    assert.equal(manager.children.length,0);
    failed='delayed';
    const old=check.loadManager({id:'report-a',status:'submitted'},false);
    selected='report-b';
    resolveRead({data:null,error:Error('late unavailable')}); await old;
    assert.equal(manager.hidden,true);
    assert.equal(manager.children.length,0);
    assert.deepEqual(reads,[['report_id','report-a'],['report_id','report-a'],['report_id','report-a']]);
  } finally {
    if(original) Object.defineProperty(globalThis,'document',original);
    else delete globalThis.document;
  }
});
