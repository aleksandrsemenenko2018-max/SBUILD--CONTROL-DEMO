import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

async function verifyInviteFlow(app, assert) {
  const marker = '$("inviteForm").onsubmit=';
  const end = '$("redeemForm").onsubmit=';
  const start = app.indexOf(marker);
  assert.ok(start >= 0 && app.indexOf(end) > start);
  const sequence = app.lastIndexOf('let inviteCreateSequence=0;', start);
  const handlers = app.slice(sequence >= 0 ? sequence : start, app.indexOf(end));
  const hidden = new Set(['hidden']);
  const nodes = {
    inviteForm: {}, inviteProject: { value: 'synthetic-project' },
    inviteLink: { value: '' }, inviteResult: { textContent: '' },
    inviteShare: { classList: { add: key => hidden.add(key), remove: key => hidden.delete(key) } },
    copyInvite: {}, sendTelegram: {},
  };
  const notices = [], errors = [], clipboard = [], opened = [], requests = [];
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const sb = { functions: { invoke(_name, args) {
    requests.push(args.body);
    return requests.length === 1 ? Promise.resolve({ data: { code: 'SYNTHETIC', token: 'mock-only' } }) : pending;
  } } };
  const location = { origin: 'https://example.invalid', pathname: '/app.html' };
  const inputs = { preventDefault() {}, target: { role: 'worker' } };
  const FormData = class { constructor(target) { this.target = target; } get(key) { return this.target[key]; } };
  new Function('$', 'sb', 'status', 'err', 'location', 'FormData', 'navigator', 'window', handlers)(
    id => nodes[id], sb, x => notices.push(x), x => errors.push(x), location, FormData,
    { clipboard: { writeText: x => clipboard.push(x) } }, { open: (...args) => opened.push(args) },
  );
  await nodes.inviteForm.onsubmit(inputs);
  assert.equal(nodes.inviteLink.value, 'https://example.invalid/app.html#invite=mock-only');
  assert.ok(!hidden.has('hidden'));
  const second = nodes.inviteForm.onsubmit(inputs);
  try {
    assert.equal(nodes.inviteLink.value, '');
    assert.equal(nodes.inviteResult.textContent, '');
    assert.ok(hidden.has('hidden'));
    await nodes.copyInvite.onclick();
    nodes.sendTelegram.onclick();
  } finally {
    finish({ error: { context: { json: async () => ({ error: 'Синтетична відмова створення' }) } } });
    await second;
  }
  await nodes.copyInvite.onclick();
  nodes.sendTelegram.onclick();
  assert.ok(!clipboard.length && !opened.length);
  assert.equal(nodes.inviteLink.value, '');
  assert.ok(hidden.has('hidden'));
  assert.equal(errors.at(-1), 'Синтетична відмова створення');
  assert.equal(requests.length, 2);
  assert.equal(requests[1].project_id, 'synthetic-project');
  assert.equal(requests[1].role, 'worker');
}

test('a pending or refused Telegram invitation does not leave the previous link available to share', async () => {
  await verifyInviteFlow(readFileSync(new URL('../app.html', import.meta.url), 'utf8'), assert);
});
