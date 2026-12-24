import assert from 'node:assert/strict';
import test from 'node:test';
import { mountCashProjection } from '../modules/cash-projection-ui.js';

test('a saved cash projection cannot erase a movement still being entered during load', async () => {
  const events = {};
  const node = () => ({ value: '', children: [], addEventListener() {},
    replaceChildren(...children) { this.children = children; } });
  const fields = { opening: node(), date: node(), direction: node(), amount: node() };
  const form = { ...node(), elements: fields, reset() {
    fields.opening.value = '0'; fields.date.value = ''; fields.direction.value = 'out';
    fields.amount.value = '';
  } };
  const list = node(), movements = { ...node(), querySelector: () => node() };
  const status = node(), load = node(), save = node();
  const els = { form, '[role=status]': status, ol: list, '[data-cash-movements]': movements,
    '[data-cash-period]': node(), '[data-cash-load]': load, '[data-cash-save]': save, '[data-clear]': node() };
  const panel = { ownerDocument: {}, querySelector: key => els[key] };
  let release;
  const db = { rpc(name, params) {
    events.name = name;
    events.params = params;
    return new Promise(resolve => { release = resolve; });
  } };
  const projection = mountCashProjection(panel, db);
  projection.setScope('actor-a', 'project-a');
  load.onclick();
  assert.deepEqual(events, { name: 'sbuild_get_cash_projection_draft', params: { p_project_id: 'project-a' } });
  fields.date.value = '2026-12-22';
  fields.direction.value = 'in';
  fields.amount.value = '125,50';
  release({ data: { revision: 2, opening_cents: 50000, movements: [] } });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual([fields.date.value, fields.direction.value, fields.amount.value, fields.opening.value],
    ['2026-12-22', 'in', '125,50', '0']);
  assert.equal(load.disabled, false);
  assert.equal(save.disabled, false);

  form.reset();
  load.onclick();
  release({ data: { revision: 2, opening_cents: 50000, movements: [] } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(fields.opening.value, '500.00');
  assert.equal(fields.amount.value, '');
  assert.equal(load.disabled, false);
});
