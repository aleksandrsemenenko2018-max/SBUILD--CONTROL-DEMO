import assert from 'node:assert/strict';
import test from 'node:test';
import { createMaterialCustody } from '../modules/material-custody-ui.js';

const issueRpc = 'sbuild_issue_material_to_worker';
const settleRpc = 'sbuild_settle_worker_material';
const rosterRpc = 'sbuild_work_assignment_roster';
const issued = { movement_id: 'issue', worker_id: 'worker', quantity: 10, settled_quantity: 2 };
const form = { worker: 'worker', zone: 'zone', material: ' Суміш ', unit: 'кг', quantity: '1.250' };
const manager = { actor: 'manager', role: 'foreman', project: 'project' };

function fixture(initial = manager) {
  const state = { scope: initial, responses: new Map() };
  const calls = [];
  let ids = 0;
  const sb = {
    from(table) {
      calls.push(['from', table]);
      return {
        select() { return this; },
        eq(...args) { calls.push(['filter', table, ...args]); return this; },
        order() { return this; },
        then(resolve) {
          resolve({ data: table === 'sbuild_zones' ? [{ id: 'zone', name: 'Зона' }] : [issued] });
        },
      };
    },
    async rpc(name, payload) {
      calls.push([name, payload]);
      if (state.responses.has(name)) return state.responses.get(name);
      if (name === rosterRpc) return { data: [{ user_id: 'worker', full_name: 'Працівник' }] };
      return { data: name === issueRpc ? 'issue' : true };
    },
  };
  const custody = createMaterialCustody(sb, () => state.scope, () => 'op-' + ++ids);
  return { custody, state, calls };
}

test('reads a scoped roster and zones and issues material with exact retry identity', async () => {
  const { custody, state, calls } = fixture();
  const view = await custody.read(custody.capture());
  assert.ok(calls.some(call => call[0] === rosterRpc && call[1].p_project_id === 'project'));
  assert.deepEqual(calls.filter(call => call[0] === 'filter'), [
    ['filter', 'sbuild_material_worker_issues', 'project_id', 'project'],
    ['filter', 'sbuild_zones', 'project_id', 'project'],
  ]);
  assert.throws(() => custody.issue(view, { ...form, worker: 'other' }), /працівника/);
  assert.throws(() => custody.issue(view, { ...form, zone: 'other' }), /зону/);
  const error = { code: 'network' };
  state.responses.set(issueRpc, { error });
  await assert.rejects(custody.issue(view, form), value => value === error);
  await assert.rejects(custody.issue(view, { ...form, quantity: '1.25' }), value => value === error);
  await assert.rejects(custody.issue(view, { ...form, quantity: '1.5' }), value => value === error);
  assert.deepEqual(calls.filter(call => call[0] === issueRpc).map(call => call[1].p_operation_id),
    ['op-1', 'op-1', 'op-2']);
  assert.deepEqual(calls.find(call => call[0] === issueRpc)[1], {
    p_operation_id: 'op-1', p_project_id: 'project', p_zone_id: 'zone', p_worker_id: 'worker',
    p_material_name: 'Суміш', p_unit: 'кг', p_quantity: 1.25,
  });
  state.responses.delete(issueRpc);
  await custody.retry(view.scope, custody.retries(view.scope)[0]);
  assert.deepEqual(custody.retries(view.scope).map(op => op.id), ['op-2']);
});

test('worker can record their own consumption but cannot return or issue', async () => {
  const { custody, calls } = fixture({ ...manager, role: 'worker', actor: 'worker' });
  const view = await custody.read(custody.capture());
  assert.ok(calls.some(call => call[2] === 'worker_id' && call[3] === 'worker'));
  assert.ok(!calls.some(call => call[0] === rosterRpc));
  assert.throws(() => custody.issue(view, form), /працівника/);
  assert.throws(() => custody.settle(view, 'issue', 'return', 1), /недоступна/);
  assert.throws(() => custody.settle(view, 'other', 'consume', 1), /недоступна/);
  assert.throws(() => custody.settle(view, 'issue', 'consume', '0.0001'), /точністю/);
  await custody.settle(view, 'issue', 'consume', 2.5);
  assert.deepEqual(calls.at(-1), [settleRpc, {
    p_operation_id: 'op-1', p_issue_id: 'issue', p_kind: 'consume', p_quantity: 2.5,
  }]);
});

test('supervisor returns materials without creating duplicate movement calls on retry', async () => {
  const { custody, state, calls } = fixture();
  const view = await custody.read(custody.capture());
  assert.throws(() => custody.settle(view, 'issue', 'consume', 1), /недоступна/);
  state.responses.set(settleRpc, { data: null });
  await assert.rejects(custody.settle(view, 'issue', 'return', 2), /підтвердження/);
  state.responses.delete(settleRpc);
  await custody.retry(view.scope, custody.retries(view.scope)[0]);
  const writes = calls.filter(call => call[0] === settleRpc);
  assert.equal(writes.length, 2);
  assert.deepEqual(writes[0], writes[1]);
  assert.equal(writes[1][1].p_kind, 'return');
  assert.deepEqual(custody.retries(view.scope), []);
});

test('ignores stale project reads and clears prior-account retry operations', async () => {
  const { custody, state, calls } = fixture();
  const first = custody.capture();
  const read = custody.read(first);
  state.scope = { ...manager, project: 'other' };
  await assert.rejects(read, /змінився/);
  assert.throws(() => custody.issue({ scope: first, workers: [{ user_id: 'worker' }],
    zones: [{ id: 'zone' }] }, form), /змінився/);
  assert.ok(!calls.some(call => call[0] === issueRpc));
  state.scope = manager;
  const view = await custody.read(custody.capture());
  state.responses.set(issueRpc, { error: new Error('lost') });
  await assert.rejects(custody.issue(view, form), /lost/);
  const pending = custody.retries(view.scope)[0];
  state.scope = { ...manager, actor: 'another' };
  const another = custody.capture();
  assert.deepEqual(custody.retries(another), []);
  assert.throws(() => custody.retry(another, pending), /змінився/);
});

test('does not fall back when the roster RPC is unavailable', async () => {
  const { custody, state, calls } = fixture();
  const error = { code: 'PGRST202' };
  state.responses.set(rosterRpc, { error });
  await assert.rejects(custody.read(custody.capture()), value => value === error);
  assert.ok(!calls.some(call => call.includes('sbuild_profiles') || call.includes('sbuild_inventory_movements')));
});

test('does not dispatch a queued write after the active project changes', async () => {
  const { custody, state, calls } = fixture();
  const view = await custody.read(custody.capture());
  const write = custody.issue(view, form);
  state.scope = { ...manager, project: 'other' };
  await assert.rejects(write, /змінився/);
  assert.ok(!calls.some(call => call[0] === issueRpc));
});
