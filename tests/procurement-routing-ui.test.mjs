import assert from 'node:assert/strict';
import test from 'node:test';
import { createProcurementRouting } from '../modules/procurement-routing-ui.js';

const roster = 'sbuild_material_request_manager_roster';
const configure = 'sbuild_set_material_request_manager';
const acknowledge = 'sbuild_acknowledge_material_request_assignment';
const setup = { actor: 'owner', role: 'owner', project: 'project' };
const assignments = [
  { request_id: 'one', manager_id: 'foreman', acknowledged_at: null },
  { request_id: 'two', manager_id: 'owner', acknowledged_at: null },
  { request_id: 'three', manager_id: 'foreman', acknowledged_at: '2026-12-13T00:00:00Z' },
];

function fixture(initial = setup) {
  const state = { scope: initial, responses: new Map() };
  const calls = [];
  const client = {
    from(table) {
      calls.push(['read', table]);
      const filters = new Map();
      const result = () => state.responses.get(table) ?? {
        data: table.endsWith('_routes') ? { manager_id: 'foreman' } :
          assignments.filter(row => !filters.has('manager_id') || row.manager_id === filters.get('manager_id')),
      };
      return {
        select() { return this; },
        eq(column, value) { filters.set(column, value); calls.push(['filter', table, column, value]); return this; },
        order() { return this; },
        maybeSingle() { return Promise.resolve(result()); },
        then(resolve) { resolve(result()); },
      };
    },
    async rpc(name, args) {
      calls.push([name, args]);
      return state.responses.get(name) ??
        { data: name === roster ? [{ user_id: 'foreman', full_name: 'Виконроб' }] : true };
    },
  };
  return { state, calls, routing: createProcurementRouting(client, () => state.scope) };
}

test('owner reads scoped settings, roster and assignment history and configures via audited RPC only', async () => {
  const { routing, calls } = fixture();
  const view = await routing.read(routing.capture());
  assert.equal(view.route.manager_id, 'foreman');
  assert.deepEqual([...view.candidates], [['owner', 'Я · власник об’єкта'], ['foreman', 'Виконроб']]);
  assert.deepEqual(view.assignments, assignments);
  assert.ok(calls.filter(call => call[0] === 'filter').every(call => call[2] === 'project_id' && call[3] === 'project'));
  assert.ok(calls.some(call => call[0] === roster && call[1].p_project_id === 'project'));
  await assert.rejects(routing.save(view, 'foreign'), /відповідального/);
  await routing.save(view, 'foreman');
  await routing.save(view, null);
  assert.deepEqual(calls.filter(call => call[0] === configure), [
    [configure, { p_project_id: 'project', p_manager_id: 'foreman' }],
    [configure, { p_project_id: 'project', p_manager_id: null }],
  ]);
});

test('only the named recipient acknowledges an assigned and unacknowledged request', async () => {
  const { routing, calls } = fixture({ ...setup, actor: 'foreman', role: 'foreman' });
  const view = await routing.read(routing.capture());
  assert.equal(view.route, null);
  assert.deepEqual(view.assignments.map(row => row.request_id), ['one', 'three']);
  assert.ok(calls.some(call => call[0] === 'filter' && call[2] === 'manager_id' && call[3] === 'foreman'));
  assert.ok(!calls.some(call => call[0] === roster || call[1] === 'sbuild_material_request_routes'));
  await assert.rejects(routing.save(view, null), /відповідального/);
  await assert.rejects(routing.acknowledge(view, 'two'), /призначений/);
  await assert.rejects(routing.acknowledge(view, 'three'), /призначений/);
  await routing.acknowledge(view, 'one');
  assert.deepEqual(calls.filter(call => call[0] === acknowledge), [[acknowledge, { p_request_id: 'one' }]]);
});

test('checks session and project scope before using a loaded view', async () => {
  const { routing, state, calls } = fixture();
  const scope = routing.capture();
  const loading = routing.read(scope);
  state.scope = { ...setup, project: 'other' };
  await assert.rejects(loading, /змінився/);
  state.scope = setup;
  const view = await routing.read(routing.capture());
  state.scope = { ...setup, actor: 'other' };
  await assert.rejects(routing.save(view, 'foreman'), /змінився/);
  await assert.rejects(routing.acknowledge(view, 'two'), /змінився/);
  assert.ok(!calls.some(call => [configure, acknowledge].includes(call[0])));
  state.scope = { ...setup, role: 'worker' };
  await assert.rejects(routing.read(routing.capture()), /змінився/);
});

test('fails closed on roster and configuration RPC failures without direct writes', async () => {
  const { routing, state, calls } = fixture();
  const unavailable = { code: 'PGRST202', message: 'Unavailable' };
  state.responses.set(roster, { error: unavailable });
  await assert.rejects(routing.read(routing.capture()), error => error === unavailable);
  state.responses.delete(roster);
  const view = await routing.read(routing.capture());
  const denied = { code: '22023', message: 'Choose an active manager for this project' };
  state.responses.set(configure, { error: denied });
  await assert.rejects(routing.save(view, 'foreman'), error => error === denied);
  state.responses.set(acknowledge, { data: false });
  await assert.rejects(routing.acknowledge(view, 'two'), /не отримано/);
  assert.ok(!calls.some(call => (call[1] ?? '').toString().includes('sbuild_profiles')));
});
