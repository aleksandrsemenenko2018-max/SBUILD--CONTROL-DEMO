import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createInventoryOperation } from '../modules/inventory-operation.js';

const confirmedMovement = '00000000-0000-4000-8000-000000000088';

test('retries ambiguous inventory calls using one operation and one receipt', async () => {
  const sent = [];
  let uploads = 0;
  let ids = 0;
  const record = createInventoryOperation(async body => {
    sent.push(body);
    if (sent.length === 1) throw new Error('connection lost');
    return { data: confirmedMovement };
  }, () => 'attempt-' + ++ids);
  const input = { payload: { p_kind: 'receipt', p_quantity: 3 }, file: 'first attachment' };
  const upload = () => 'receipt-' + ++uploads;
  await assert.rejects(record(input, upload), /connection lost/);
  assert.deepEqual(await record(input, upload), { data: confirmedMovement });
  assert.deepEqual(sent[0], sent[1]);
  assert.equal(uploads, 1);
  await record(input, upload);
  assert.notEqual(sent[2].p_operation_id, sent[1].p_operation_id);
});

test('blocks overlapping submissions and uses a new key for changed input', async () => {
  let settle;
  let ids = 0;
  const sent = [];
  const record = createInventoryOperation(body => {
    sent.push(body);
    if (sent.length === 1) return new Promise(resolve => { settle = resolve; });
    return { data: confirmedMovement };
  }, () => ++ids);
  const first = record({ payload: { p_quantity: 1 } }, () => null);
  assert.deepEqual(await record({ payload: { p_quantity: 1 } }, () => null), { busy: true });
  settle({ error: { message: 'cannot confirm' } });
  await first;
  await record({ payload: { p_quantity: 2 } }, () => null);
  assert.deepEqual(sent.map(body => body.p_operation_id), [1, 2]);
});

test('an empty warehouse acknowledgement keeps the same operation ID and uploaded receipt for retry', async () => {
  const sent=[];
  let keyCount=0, uploadCount=0;

  const operation=createInventoryOperation(async args=>{
    sent.push(args);
    return {error:null,data:sent.length===1 ? null : confirmedMovement};
  },()=> 'synthetic-' + ++keyCount);
  const input={payload:{p_kind:'receipt',p_project_id:'synthetic-project',p_quantity:8},file:'synthetic-file-hash'};
  const upload=()=> 'synthetic-receipt-' + ++uploadCount;
  const first=await operation(input,upload);
  assert.match(first.error?.message??'',/не підтвердив складський рух/);
  assert.equal((await operation(input,upload)).data,confirmedMovement);
  assert.equal(uploadCount,1);
  assert.equal(keyCount,1);
  assert.deepEqual(sent[0],sent[1]);
});

test('an unrelated warehouse movement does not discard the original replay proof',async()=>{
 const sent=[],store=new Map();
 let ids=0,uploads=0,loseResponse=true;
 const record=createInventoryOperation(async body=>{
  sent.push(body);
  const result=store.get(body.p_operation_id) ?? ('00000000-0000-4000-8000-'+String(store.size+10).padStart(12,'0'));
  store.set(body.p_operation_id,result);
  if(loseResponse){loseResponse=false;throw Error('recorded but response lost');}
  return {data:result};
 },()=> 'synthetic-'+ ++ids);
 const scope={actor:'owner',receipt:null};
 const a={...scope,payload:{p_project_id:'project-a',p_kind:'receipt',p_material_name:'Матеріал A',p_quantity:3},file:'a-digest'};
 const b={...scope,payload:{p_project_id:'project-b',p_kind:'receipt',p_material_name:'Матеріал B',p_quantity:7},file:'b-digest'};
 const upload=()=> 'receipt-'+ ++uploads;
 await assert.rejects(record(a,upload),/recorded but response lost/);
 await record(b,upload);
 await record(a,upload);
 assert.deepEqual(sent[0],sent[2]);
 assert.notEqual(sent[0].p_operation_id,sent[1].p_operation_id);
 assert.equal(uploads,2);
 assert.equal(store.size,2);
 await record(a,upload);
 assert.notEqual(sent[0].p_operation_id,sent[3].p_operation_id);
 assert.equal(store.size,3);
});


test('the warehouse replay bound never evicts a prior unresolved actor or project scope',async()=>{
 const sent=[];
 let ids=0;
 let confirmation=false;
 const record=createInventoryOperation(async args=>{
  sent.push(args);return {data:confirmation?confirmedMovement:null};
 },()=> 'case-'+ ++ids);
 const payload={p_project_id:'project-a',p_kind:'receipt',p_quantity:3};
 const first={actor:'owner-a',payload}, second={actor:'owner-b',payload};
 await record(first,()=>null);
 await record(second,()=>null);
 assert.notEqual(sent[0].p_operation_id,sent[1].p_operation_id);
 for(let i=0;i<30;i++)await record({actor:'owner-a',payload:{...payload,p_quantity:i+4}},()=>null);
 const extra={actor:'owner-a',payload:{...payload,p_quantity:35}};
 const blocked=await record(extra,()=>{throw Error('No upload when the pending limit is reached');});
 assert.equal(blocked.error.code,'SBUILD_PENDING_INVENTORY_LIMIT');
 assert.equal(sent.length,32);
 confirmation=true;
 await record(first,()=>{throw Error('No new upload for the first pending movement');});
 assert.deepEqual(sent[32],sent[0]);
 await record(extra,()=>null);
 assert.equal(sent.length,34);
});

test('a warehouse movement stops before write if its scope changes during upload',async()=>{
 const sent=[];
 let current=true;
 const record=createInventoryOperation(async args=>{sent.push(args);return {data:confirmedMovement};},()=> 'scope-case');
 const input={actor:'owner',payload:{p_project_id:'project-a',p_kind:'receipt',p_quantity:3}};
 const result=await record(input,()=>{current=false;return 'synthetic-path';},()=>current);
 assert.deepEqual(result,{busy:true});
 assert.deepEqual(sent,[]);
 current=true;
 assert.equal((await record(input,()=>{throw Error('no repeat upload');},()=>current)).data,confirmedMovement);
 assert.equal(sent[0].p_receipt_reference,'synthetic-path');
});


test('authoritative rejections free new slots without forgetting an earlier ambiguous write',async()=>{
 const ids=[];
 let outcome={error:{code:'22023'}},counter=0;
 const record=createInventoryOperation(async args=>{ids.push(args.p_operation_id);return outcome;},()=> 'case-'+ ++counter);
 const input=i=>({actor:'owner',payload:{p_project_id:'project',p_kind:'receipt',p_quantity:i}});
 for(let i=1;i<=33;i++)assert.equal((await record(input(i),()=>null)).error.code,'22023');
 outcome={data:null};
 await record(input(34),()=>null);
 outcome={error:{code:'42501'}};
 await record(input(34),()=>null);
 outcome={data:confirmedMovement};
 await record(input(34),()=>null);
 assert.deepEqual(ids.slice(-3),['case-34','case-34','case-34']);
});
