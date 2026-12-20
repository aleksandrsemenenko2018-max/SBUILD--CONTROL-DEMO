import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMaterialRequestSubmission } from '../modules/material-request-submission.js';

test('lost material request reply reserves an ID until that exact row is confirmed', async () => {
  const rows = new Map();
  const posted = [];
  const reads = [];
  let drop = true;
  let hide = false;
  let mismatch = false;
  const submit = createMaterialRequestSubmission({
    from(table) {
      assert.equal(table, 'sbuild_material_requests');
      return {
        async insert(row) {
          posted.push(row.id);
          if (rows.has(row.id)) return { status:409, error:{ code:'23505' } };
          rows.set(row.id, { ...row });
          if (drop) return { status:0, error:{ message:'lost reply' } };
          return { status:201 };
        },
        select(columns) {
          assert.ok(columns.includes('quantity'));
          const filters = {};
          return {
            eq(key, value) { filters[key] = value; return this; },
            async maybeSingle() {
              reads.push(filters);
              const row = rows.get(filters.id);
              if (hide || !row || row.project_id !== filters.project_id || row.requested_by !== filters.requested_by)
                return { data:null };
              return { data:{ ...row, quantity:mismatch ? row.quantity+1 : String(row.quantity) } };
            },
          };
        },
      };
    },
  });
  const payload = { project_id:'project-a', zone_id:'room-a', requested_by:'worker-a',
    work_type:'Finish', material_name:'Mortar', unit:'kg', quantity:4.25, status:'requested' };
  const scope = { epoch:1, role:'worker', isCurrent:() => true };

  await assert.rejects(submit(payload, scope), { message:'lost reply',materialRequestUnconfirmed:true });
  const original = posted[0];
  assert.equal(rows.size, 1);

  hide = true;
  await assert.rejects(submit(payload, scope), { code:'23505',materialRequestUnconfirmed:true });
  hide = false;
  mismatch = true;
  await assert.rejects(submit(payload, scope), { code:'23505',materialRequestUnconfirmed:true });
  mismatch = false;
  await submit(payload, scope);
  assert.deepEqual(posted, [original, original, original, original]);
  assert.equal(rows.size, 1);
  assert.deepEqual(reads, Array(3).fill({ id:original, project_id:'project-a', requested_by:'worker-a' }));

  await assert.rejects(submit(payload, scope), { message:'lost reply',materialRequestUnconfirmed:true });
  const newRequest = posted.at(-1);
  assert.notEqual(newRequest, original);
  drop = false;
  await submit({ ...payload, project_id:'project-b', zone_id:'room-b' }, scope);
  assert.notEqual(posted.at(-1), newRequest);
  assert.notEqual(posted.at(-1), original);
  await submit(payload, scope);
  assert.equal(posted.at(-1), newRequest);
  assert.equal(rows.size, 3);

  drop = true;
  await assert.rejects(submit(payload, scope), { message:'lost reply',materialRequestUnconfirmed:true });
  const workerRequest = posted.at(-1);
  drop = false;
  await submit(payload, { ...scope, role:'foreman' });
  assert.notEqual(posted.at(-1), workerRequest);
  assert.equal(rows.size, 5);
});

test('explicit retry after a gateway timeout confirms the original material request', async () => {
  const rows = new Map(), sent = [];
  const submit = createMaterialRequestSubmission({
    from() {
      return {
        async insert(row) {
          sent.push(row.id);
          if (rows.has(row.id)) return { status:409, error:{ code:'23505' } };
          rows.set(row.id, row);
          return sent.length === 1 ? { status:504, error:{ message:'gateway timeout' } } : { status:201 };
        },
        select() {
          const filters = {};
          return {
            eq(key, value) { filters[key] = value; return this; },
            async maybeSingle() {
              const row = rows.get(filters.id);
              return { data:row?.project_id === filters.project_id && row?.requested_by === filters.requested_by ? row : null };
            }
          };
        }
      };
    }
  });
  const payload = { project_id:'project-a', zone_id:'room-a', requested_by:'worker-a',
    work_type:'Finish', material_name:'Mortar', unit:'kg', quantity:4.25, status:'requested' };
  const scope = { epoch:1, role:'worker', isCurrent:() => true };
  await assert.rejects(submit(payload, scope), { message:'gateway timeout',materialRequestUnconfirmed:true });
  assert.equal(sent.length, 1);
  await submit(payload, scope);
  assert.equal(sent[1], sent[0]);
  assert.equal(rows.size, 1);
});

test('a definite material request rejection does not get an unconfirmed retry status',async()=>{
 const posted=[],payload={project_id:'project-a',requested_by:'worker-a'};
 const submit=createMaterialRequestSubmission({from:()=>({async insert(row){
  posted.push(row.id);return posted.length===1 ? {status:400,error:{message:'Invalid'}} : {status:201};
 }})});
 const scope={epoch:1,role:'worker',isCurrent:()=>true};
 await assert.rejects(submit(payload,scope),error=>error.message==='Invalid'&&!error.materialRequestUnconfirmed);
 await submit(payload,scope);
 assert.notEqual(posted[0],posted[1]);
});
