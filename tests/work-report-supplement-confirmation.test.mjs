import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mountWorkReportSupplement } from '../modules/work-report-supplements.js';

test('a missing supplemental report UUID is not success, and a failed refresh does not undo confirmed success', async t => {
  class Element {
    children = [];
    append(...nodes) { this.children.push(...nodes); }
    setAttribute() {}
    reset() { resets++; }
  }
  let resets = 0, refreshes = 0;
  const calls = [];
  const previousDocument = globalThis.document;
  const previousOption = globalThis.Option;
  globalThis.document = { createElement: () => new Element() };
  globalThis.Option = class {};
  t.after(() => {globalThis.document=previousDocument; globalThis.Option=previousOption;});
  const row = new Element();
  const id = '10000000-0000-4000-8000-000000000901';
  mountWorkReportSupplement(row, { id, unit: 'м²' }, {
    sb: { async rpc(name, payload) {
      calls.push({name,payload});
      return {data:calls.length===1 ? null : id,error:null};
    } },
    canSubmit: () => true, units: ['м²'],
    async refresh() {refreshes++; throw Error('Read unavailable');}
  });
  const form = row.children[0].children[1];
  form.children[0].children.at(-1).value = 'Пропущені роботи';
  form.children[1].children.at(-1).valueAsNumber = 3;
  const feedback = form.children.at(-1);
  const event = {preventDefault(){}};
  await form.onsubmit(event);
  assert.match(feedback.textContent, /Не вдалося підтвердити подання/u);
  assert.equal(resets,0);
  assert.equal(refreshes,0);
  await form.onsubmit(event);
  assert.deepEqual(calls[1],calls[0]);
  assert.equal(resets,1);
  assert.equal(refreshes,1);
  assert.match(feedback.textContent,/Окремий звіт подано на погодження/u);
  assert.doesNotMatch(feedback.textContent,/Повторіть спробу/u);
});

test('a newly edited supplement cannot replay the earlier operation key', async t => {
  class Element {
    children = [];
    append(...nodes) { this.children.push(...nodes); }
    setAttribute() {}
    reset() {}
  }
  const oldDocument = globalThis.document, oldOption = globalThis.Option;
  globalThis.document = { createElement: () => new Element() };
  globalThis.Option = class {};
  t.after(() => { globalThis.document = oldDocument; globalThis.Option = oldOption; });
  const row = new Element(), calls = [];
  const id = '10000000-0000-4000-8000-000000000902';
  mountWorkReportSupplement(row, { id, unit: 'м²' }, {
    sb: { async rpc(_name, payload) {
      calls.push(payload);
      return calls.length === 1 ? { error:{code:'22023'} } : { data:id };
    } },
    canSubmit: () => true, units: ['м²'], async refresh() {}
  });
  const form = row.children[0].children[1];
  const input = form.children[0].children.at(-1);
  input.value = 'До уточнення';
  form.children[1].children.at(-1).valueAsNumber = 3;
  const event = { preventDefault() {} };
  await form.onsubmit(event);
  input.value = 'Після уточнення';
  await form.onsubmit(event);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].p_description, 'Після уточнення');
  assert.notEqual(calls[1].p_operation_id, calls[0].p_operation_id);
});

test('a confirmed supplement does not reuse its operation key for a new identical submission after refresh failure',async t=>{
 class Element {
  children=[];
  append(...nodes){this.children.push(...nodes);}
  setAttribute(){}
  reset(){}
 }
 const previousDocument=globalThis.document,previousOption=globalThis.Option;
 globalThis.document={createElement:()=>new Element()};
 globalThis.Option=class {};
 t.after(()=>{globalThis.document=previousDocument;globalThis.Option=previousOption;});
 const row=new Element(),calls=[],records=new Map();
 const id='10000000-0000-4000-8000-000000000903';
 mountWorkReportSupplement(row,{id,unit:'м²'},{
  sb:{async rpc(_name,args){
   calls.push(args);
   if(!records.has(args.p_operation_id))records.set(args.p_operation_id,
    '10000000-0000-4000-8000-'+String(records.size+950).padStart(12,'0'));
   return {data:records.get(args.p_operation_id)};
  }},
  canSubmit:()=>true,units:['м²'],async refresh(){throw Error('Read unavailable');}
 });
 const form=row.children[0].children[1],event={preventDefault(){}};
 function fill(){form.children[0].children.at(-1).value='Пропущені роботи';form.children[1].children.at(-1).valueAsNumber=3;}
 fill();
 await form.onsubmit(event);
 assert.match(form.children.at(-1).textContent,/Окремий звіт подано на погодження/u);
 fill();
 await form.onsubmit(event);
 assert.equal(records.size,2);
 assert.notEqual(calls[0].p_operation_id,calls[1].p_operation_id);
 assert.deepEqual({...calls[0],p_operation_id:calls[1].p_operation_id},calls[1]);
});
