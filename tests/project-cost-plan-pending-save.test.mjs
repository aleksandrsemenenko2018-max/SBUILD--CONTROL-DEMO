import assert from 'node:assert/strict';
import test from 'node:test';
import { mountProjectCostPlan } from '../modules/project-cost-plan.js';

test('a same-project finance reload does not mask a failed planned cost save', async () => {
  let settleSave, reads = 0, project = 'project-a', savedCents = 1000;
  const writes = [];
  const element = () => ({
    attrs: new Map(),
    setAttribute(key, value) { this.attrs.set(key, value); },
    getAttribute(key) { return this.attrs.get(key); },
    removeAttribute(key) { this.attrs.delete(key); },
    addEventListener(name, handler) { this[name] = handler; },
  });
  const input = element(), button = element(), status = element(), form = element();
  form.elements = { amount: input };
  form.reset = () => { input.value = ''; };
  form.querySelector = () => button;
  const panel = Object.assign(element(), {
    open: true,
    ownerDocument: {},
    querySelector(selector) { return selector === 'form' ? form : status; },
  });
  const db = { from(table) {
    assert.equal(table, 'sbuild_project_cost_plans');
    return {
      select() { return this; }, eq() { return this; }, order() { return this; }, limit() { return this; },
      async maybeSingle() { reads++; return { data: { planned_cents: savedCents } }; },
      insert(payload) { writes.push(payload); return new Promise(resolve => { settleSave = resolve; }); },
    };
  } };
  const view = mountProjectCostPlan(db, panel, () => ({ actor: 'owner', project, owner: true }));
  view.update(2);
  await Promise.resolve();
  input.value = '0';
  input.input();
  const event = { preventDefault() {} };
  const pending = form.submit(event);

  view.update(3);
  await Promise.resolve();
  assert.equal(button.disabled, true);
  assert.equal(reads, 1);
  await form.submit(event);
  assert.deepEqual(writes, [{ project_id: 'project-a', planned_cents: 0 }]);

  settleSave({ error: new Error('Synthetic save rejection') });
  await pending;
  assert.equal(status.textContent, 'Не вдалося записати бюджет.');
  assert.equal(input.value, '0');
  assert.equal(button.disabled, false);

  const confirmed = form.submit(event);
  savedCents = 0;
  settleSave({ error: null });
  await confirmed;
  assert.equal(reads, 2);
  assert.equal(input.value, '0.00');
  assert.equal(button.disabled, false);

  const oldScopeSave = form.submit(event);
  const settleOldScope = settleSave;
  project = 'project-b';
  savedCents = 1250;
  view.update(4);
  await Promise.resolve();
  assert.equal(reads, 3);
  assert.equal(input.value, '12.50');
  assert.equal(button.disabled, false);
  const current = status.textContent;
  settleOldScope({ error: new Error('Late rejection from project A') });
  await oldScopeSave;
  assert.equal(status.textContent, current);
  assert.equal(input.value, '12.50');
  assert.equal(reads, 3);
});
