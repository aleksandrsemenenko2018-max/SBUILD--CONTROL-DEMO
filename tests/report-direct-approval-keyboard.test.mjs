import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';

const app = readFileSync(new URL('../app.html', import.meta.url), 'utf8');
const start = app.indexOf('if(owner&&r.status==="submitted"&&r.approval_route==="direct"&&r.worker_id!==user?.id)');
const end = app.indexOf('if(owner&&r.status==="foreman_approved")', start);
const source = app.slice(start, end);

test('direct owner approval keeps a keyboard continuation without moving focus on cancel or refusal', async () => {
  const document = {createElement: () => ({})};
  const outside = {};
  const filter = {focus() { document.activeElement = this; }};
  const report = {id: 'direct-report', worker_id: 'other-worker', status: 'submitted', approval_route: 'direct'};
  const user = {id: 'owner'};
  const statuses = [];
  const requests = [];
  let button;
  let confirmed = false;
  let fail = false;
  let onRedrawStarted;
  let redraws = 0;
  const loadReports = async (beforeRedraw) => {
    await new Promise(resolve => { onRedrawStarted(resolve); });
    beforeRedraw?.();
    redraws++;
    if (document.activeElement === button) document.activeElement = null;
  };
  runInNewContext(source, {
    owner: true, r: report, user, document, loadReports,
    d: {append: (_, control) => { button = control; }},
    confirm: () => confirmed, err: error => statuses.push(error),
    i18n: {translate: key => key, setText: (_, key) => statuses.push(key)},
    sb: {rpc: async (name, args) => {
      requests.push([name, args.p_report_id]);
      return fail ? {error: 'denied'} : {data: true, error: null};
    }},
    $: id => id === 'reportListStatus' ? filter : {}
  });
  document.activeElement = button;
  await button.onclick();
  assert.equal(requests.length, 0);
  assert.equal(document.activeElement, button);

  confirmed = true;
  fail = true;
  await button.onclick();
  assert.equal(redraws, 0);
  assert.equal(document.activeElement, button);
  assert.equal(statuses.at(-1), 'denied');

  async function beginConfirmedRedraw() {
    const started = new Promise(resolve => { onRedrawStarted = resolve; });
    const action = button.onclick();
    const finish = await Promise.race([started, action.then(() => {
      throw new Error('Direct approval completed without starting a report redraw');
    })]);
    return {action, finish};
  }

  fail = false;
  const approved = await beginConfirmedRedraw();
  approved.finish();
  await approved.action;
  assert.equal(document.activeElement, filter);
  assert.equal(statuses.at(-1), 'reportReview.finalApproved');

  document.activeElement = button;
  const otherFocus = await beginConfirmedRedraw();
  document.activeElement = outside;
  otherFocus.finish();
  await otherFocus.action;
  assert.equal(document.activeElement, outside);
  assert.equal(redraws, 2);
  assert.deepEqual(requests, Array.from({length: 3}, () => ['sbuild_finalize_work_report', 'direct-report']));
});
