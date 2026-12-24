import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';

const app = readFileSync(new URL('../app.html', import.meta.url), 'utf8');
const source = app.slice(app.indexOf('async function transitionReportApproval('), app.indexOf('\nasync function loadReports('));

test('focused staged approval preserves a keyboard continuation after a redraw, including a concurrent transition', async () => {
  const report = {id: 'report-1', status: 'submitted'};
  const document = {};
  const outside = {};
  const filter = {focus() { document.activeElement = this; }};
  const statuses = [];
  const attrs = new Map();
  const button = {
    isConnected: true,
    get disabled() { return this._disabled; },
    set disabled(value) {
      this._disabled = value;
      if (value && document.activeElement === this) document.activeElement = null;
    },
    getAttribute: (name) => attrs.get(name),
    setAttribute: (name, value) => attrs.set(name, value),
    removeAttribute: (name) => attrs.delete(name)
  };
  let resolveRequest;
  let updates = 0;
  let redraws = 0;
  const sb = {from: () => ({
    update() { updates++; return this; },
    eq() { return this; },
    select() { return new Promise((resolve) => { resolveRequest = resolve; }); }
  })};
  const loadReports = async (beforeRedraw) => {
    beforeRedraw?.();
    redraws++;
    if (document.activeElement === button) document.activeElement = null;
  };
  const transition = runInNewContext(source + '\ntransitionReportApproval', {
    document, user: {id: 'reviewer'}, authEpoch: 1, profile: {active: true}, sb, loadReports,
    i18n: {setText: (_, key) => statuses.push(key)},
    $: (id) => id === 'reportListStatus' ? filter : {}
  });
  const approve = () => transition(button, report, 'reviewer', 'foreman_approved', 'foreman_approved_by', 'reportReview.foremanComplete');
  const accepted = {data: [{id: report.id, status: 'foreman_approved'}]};
  document.activeElement = button;
  const denied = approve();
  assert.equal(document.activeElement, button);
  assert.equal(button.getAttribute('aria-disabled'), 'true');
  await approve();
  resolveRequest({error: new Error('denied')});
  await denied;
  assert.equal(document.activeElement, button);
  assert.equal(button.getAttribute('aria-disabled'), undefined);
  assert.equal(redraws, 0);
  assert.equal(updates, 1);
  assert.equal(statuses.at(-1), 'reportReview.failure');
  const success = approve();
  resolveRequest(accepted);
  await success;
  assert.equal(document.activeElement, filter);
  assert.equal(statuses.at(-1), 'reportReview.foremanComplete');
  document.activeElement = button;
  const moved = approve();
  document.activeElement = outside;
  resolveRequest(accepted);
  await moved;
  assert.equal(document.activeElement, outside);
  assert.equal(redraws, 2);
  document.activeElement = button;
  const changed = approve();
  resolveRequest({data: []});
  await changed;
  assert.equal(document.activeElement, filter);
  assert.equal(statuses.at(-1), 'reportReview.changed');
  document.activeElement = button;
  const changedWhileAway = approve();
  document.activeElement = outside;
  resolveRequest({data: []});
  await changedWhileAway;
  assert.equal(document.activeElement, outside);
  assert.equal(statuses.at(-1), 'reportReview.changed');
  assert.equal(redraws, 4);
});
