import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';

const app = readFileSync(new URL('../app.html', import.meta.url), 'utf8');
const start = app.indexOf('function mountProjectEdit(');
const source = app.slice(start, app.indexOf('\nconst projectNameOrder', start));

test('keyboard project save remains actionable after an unconfirmed response without stealing moved focus', async () => {
  const document = {createElement: () => new Control()};
  class Control {
    children = [];
    style = {};
    attrs = new Map();
    isConnected = true;
    get disabled() { return this._disabled; }
    set disabled(value) {
      this._disabled = value;
      if (value && document.activeElement === this) document.activeElement = null;
    }
    setAttribute(key, value) { this.attrs.set(key, value); }
    removeAttribute(key) { this.attrs.delete(key); }
    append(...children) { this.children.push(...children); }
    focus() { document.activeElement = this; }
  }
  const card = new Control();
  const requests = [];
  const submitResults = [];
  let finish;
  let refreshes = 0;
  const mount = runInNewContext(source + '\nmountProjectEdit', {
    document, user: {id: 'owner'}, authEpoch: 1, profile: {active: true, role: 'owner'},
    i18n: {setText: (_, key) => submitResults.push(key), setPlainText() {}},
    sb: {from: table => ({update: payload => ({eq: (key, id) => ({
      select: () => ({maybeSingle: () => {
        requests.push({table, payload, key, id});
        return new Promise(resolve => { finish = resolve; });
      }})
    })})})},
    loadProjects: async () => { refreshes++; },
    $: () => ({})
  });
  mount(card, {id: 'site-1', name: 'Стара назва'}, 'owner', 1);
  const [edit, form] = card.children;
  const [[name], [address]] = form.children.slice(0, 2).map(label => label.children.slice(1));
  const [, , save, cancel] = form.children;
  const submit = () => form.onsubmit({preventDefault() {}});
  edit.onclick();
  name.value = 'Нова назва';
  address.value = 'Збережена адреса';
  save.focus();

  const pending = submit();
  assert.equal(document.activeElement, save);
  assert.equal(save.attrs.get('aria-disabled'), 'true');
  assert.equal(cancel.disabled, true);
  await submit();
  assert.equal(requests.length, 1);
  finish({data: {id: 'other-site'}, error: null});
  await pending;
  assert.equal(refreshes, 0);
  assert.equal(document.activeElement, save);
  assert.equal(save.attrs.has('aria-disabled'), false);
  assert.equal(cancel.disabled, false);
  assert.equal(name.value, 'Нова назва');
  assert.equal(address.value, 'Збережена адреса');
  assert.equal(submitResults.at(-1), 'projectList.editFailed');

  const retry = submit();
  address.focus();
  finish({data: null, error: {message: 'denied'}});
  await retry;
  assert.equal(document.activeElement, address);
  assert.equal(refreshes, 0);
  assert.equal(requests.length, 2);
  for (const {table, payload, key, id} of requests) {
    assert.equal(table, 'sbuild_projects');
    assert.equal(key, 'id');
    assert.equal(id, 'site-1');
    assert.equal(payload.name, 'Нова назва');
    assert.equal(payload.address, 'Збережена адреса');
  }
});
