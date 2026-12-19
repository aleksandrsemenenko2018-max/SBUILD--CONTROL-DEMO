import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { createInventoryOperation } from '../modules/inventory-operation.js';

test('a late confirmed warehouse movement cannot clear a newer draft or an A→B→A visit', async () => {
  const app = await readFile(new URL('../app.html', import.meta.url), 'utf8');
  const start = app.indexOf('e("matMoveForm").onsubmit=async ev=>{');
  const end = app.indexOf('e("matBudgetForm").onsubmit', start);
  assert.ok(start >= 0 && end > start);
  const mount = new Function('e','createInventoryOperation','sb','FormData','translateMaterialStatus',
    'writeMaterialStatus','load',`
      const user={id:'synthetic-owner'}, authEpoch=1;
      let displayedProject='project-a', materialRequestVisit=0;
      function visit(project) {
        materialRequestVisit++;
        displayedProject=e('matProject').value=project;
      }
      const recordInventory=createInventoryOperation(payload=>sb.rpc('sbuild_record_inventory_once',payload));
      ${app.slice(start,end)}
      return visit;
    `);

  for (const revisit of [false, true]) {
    const button={disabled:false};
    let resets=0, reloads=0;
    const state = new Map([['kind','receipt'],['material','Mortar'],['unit','kg'],['qty','2'],
      ['receipt','original receipt']]);
    const form={ querySelector:()=>button, elements:{receiptFile:{files:[]}},
      reset(){ resets++; state.clear(); } };
    const nodes={matProject:{value:'project-a'},matZone:{value:'room-a'},matMoveRequest:{value:''},
      matMoveForm:form};
    const writes=[],messages=[];
    const reply=Promise.withResolvers();
    const visit=mount(id=>nodes[id],createInventoryOperation,{async rpc(name,payload){
      writes.push({name,payload});return reply.promise;
    }},class extends Map{constructor(){super(state);}},value=>messages.push(value),
    value=>messages.push(value),async()=>{reloads++;});

    const save=form.onsubmit({currentTarget:form,preventDefault(){}});
    await Promise.resolve();
    assert.equal(writes.length,1);
    assert.equal(writes[0].name,'sbuild_record_inventory_once');
    assert.equal(writes[0].payload.p_receipt_reference,'original receipt');
    if(revisit) {
      visit('project-b');
      visit('project-a');
    } else state.set('receipt','new unfinished receipt');
    reply.resolve({data:'00000000-0000-4000-8000-000000000001'});
    await save;

    assert.equal(resets,0);
    assert.equal(state.get('receipt'),revisit?'original receipt':'new unfinished receipt');
    assert.deepEqual(messages,revisit?[]:['moveSavedDraftKept']);
    assert.equal(reloads,revisit?0:1);
    assert.equal(writes.length,1);
  }
});
