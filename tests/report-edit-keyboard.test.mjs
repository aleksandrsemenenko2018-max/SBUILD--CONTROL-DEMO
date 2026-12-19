import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';

const app = readFileSync(new URL('../app.html', import.meta.url), 'utf8');
const start = app.indexOf('if(manager&&!["owner_approved","returned"].includes(r.status))');
const end = app.indexOf('if(manager&&r.status==="submitted"', start);
const source = app.slice(start, end);

test('editing an existing report restores keyboard continuation only at the confirmed redraw', async () => {
  const document = {createElement: () => ({})};
  const elsewhere = {};
  const filter = {focus() { document.activeElement = this; }};
  const r = {id: 'report-1', description: 'Old description', quantity: 6, status: 'submitted'};
  const userMessages = [];
  const requests = [];
  let edit;
  let answers;
  let denied = false;
  let onRedrawStarted;
  let redraws = 0;
  const loadReports = async beforeRedraw => {
    await new Promise(resolve => onRedrawStarted(resolve));
    beforeRedraw?.();
    redraws++;
    if (document.activeElement === edit) document.activeElement = null;
  };
  runInNewContext(source, {
    document, manager: true, r, loadReports, d: {append: (_, control) => { edit = control; }},
    prompt: () => answers.shift(), err: error => userMessages.push(error),
    i18n: {translate: key => key, setText: (_, key) => userMessages.push(key)},
    $: id => id === 'reportListStatus' ? filter : {},
    sb: {from: table => ({update: payload => ({eq: async (key, value) => {
      requests.push({table, payload, key, value});
      return {error: denied ? 'denied' : null};
    }})})}
  });
  document.activeElement = edit;
  answers = ['Оновлена робота', null];
  await edit.onclick();
  assert.equal(requests.length, 0);
  assert.equal(document.activeElement, edit);

  denied = true;
  answers = ['Оновлена робота', '7,5'];
  await edit.onclick();
  assert.equal(redraws, 0);
  assert.equal(document.activeElement, edit);
  assert.equal(userMessages.at(-1), 'denied');

  async function beginRedraw() {
    answers = ['Оновлена робота', '7,5'];
    const started = new Promise(resolve => { onRedrawStarted = resolve; });
    const action = edit.onclick();
    const finish = await Promise.race([started, action.then(() => {
      throw new Error('Successful report edit did not start a redraw');
    })]);
    return {action, finish};
  }
  denied = false;
  const success = await beginRedraw();
  success.finish();
  await success.action;
  assert.equal(document.activeElement, filter);
  assert.equal(userMessages.at(-1), 'reportReview.edited');

  document.activeElement = edit;
  const moved = await beginRedraw();
  document.activeElement = elsewhere;
  moved.finish();
  await moved.action;
  assert.equal(document.activeElement, elsewhere);
  assert.equal(redraws, 2);
  for (const request of requests) {
    assert.equal(request.table, 'sbuild_work_reports');
    assert.equal(request.key, 'id');
    assert.equal(request.value, r.id);
    assert.equal(request.payload.description, 'Оновлена робота');
    assert.equal(request.payload.quantity, 7.5);
    assert.equal(request.payload.status, 'submitted');
    assert.equal(request.payload.foreman_approved_by, null);
    assert.equal(request.payload.owner_approved_by, null);
  }
  assert.equal(requests.length, 3);
});
