import assert from 'node:assert/strict';
import test from 'node:test';
import { ownerExpenseSummary, privateReceiptMime } from '../modules/private-receipts.js';

test('prepares only a supported private receipt object within the currently selected project', () => {
  assert.equal(privateReceiptMime('project-a/file.PDF', 'project-a'), 'application/pdf');
  assert.equal(privateReceiptMime('project-a/file.jpeg', 'project-a'), 'image/jpeg');
  assert.equal(privateReceiptMime('project-a/file.webp', 'project-a'), 'image/webp');
  for (const candidate of ['other-project/file.jpg', 'project-a/photo.svg', 'project-a/../file.jpg', 'https://seller.example/receipt.pdf']) {
    assert.equal(privateReceiptMime(candidate, 'project-a'), null);
  }
});

test('reads only the narrow owner expense RPC and does not fall back after denial', async () => {
  const result = { data: null, error: { code: '42501' } };
  const client = {
    async rpc(name, args, options) {
      assert.equal(name, 'sbuild_owner_expense_summary');
      assert.deepEqual(args, { p_project_id: 'project-a', p_include_items: true });
      assert.equal(options.get, true);
      return result;
    },
    from() { assert.fail('Denied roles must not query legacy tables in fallback'); },
  };
  assert.deepEqual(await ownerExpenseSummary(client, 'project-a'), result);
});

test('a non-confirming expense reply is not zero actual cost for a budget comparison', async () => {
  const responses = [null, {total_amount:null,items:[]}, {total_amount:0,items:[]}];
  const client={
    async rpc() {return {data:responses.shift(),error:null};},
    from() {assert.fail('An incomplete current RPC response does not permit a legacy lookup');},
  };
  for (let index=0;index<2;index++) {
    const result=await ownerExpenseSummary(client,'synthetic-budget',false);
    assert.ok(result.error);
    assert.equal(result.data,null);
  }
  const result=await ownerExpenseSummary(client,'synthetic-budget',false);
  assert.equal(result.error,null);
  assert.equal(result.data.total_amount,0);
});

test('legacy material budget cannot treat visible expenses without their total as zero', async () => {
  let items = [{ description:'Synthetic receipt', amount:'19.75' }];
  let aggregate = null;
  const calls = [];
  const db = {
    async rpc() { return { error:{ code:'PGRST202' } }; },
    from(table) {
      calls.push(table);
      return { select() { return this; }, eq(column,value) {
        assert.deepEqual([column,value],['project_id','project-a']);
        return this;
      }, order() { return this; },
      async limit() { return { data:items }; },
      async maybeSingle() { return { data:aggregate }; } };
    },
  };
  const read = () => ownerExpenseSummary(db,'project-a');
  for (const unknown of [null, { amount:null }, [], { amount:'invalid' }]) {
    aggregate = unknown;
    const result = await read();
    assert.equal(result.data,null);
    assert.match(result.error.message,/не підтверджено/u);
  }
  items = [];
  aggregate = null;
  assert.equal((await read()).data.total_amount,0);
  aggregate = { amount:'0' };
  assert.equal((await read()).data.total_amount,'0');
  items = [{ description:'Synthetic receipt', amount:'19.75' }];
  aggregate = { amount:'100.00' };
  assert.equal((await read()).data.total_amount,'100.00');
  assert.deepEqual([...new Set(calls)],['sbuild_expenses','sbuild_project_expense_totals']);
});
