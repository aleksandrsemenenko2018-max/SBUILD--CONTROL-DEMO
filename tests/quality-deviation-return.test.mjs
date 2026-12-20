import { mountQualityDeviations } from '../modules/quality-deviations.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';

test('manager return preserves a multiline reason on refusal and same-checklist reread', async () => {
  const el = tag => ({
    tag, children: [], isConnected: true, listeners: {}, style: {}, disabled: false,
    setAttribute() {}, append(...items) { this.children.push(...items); },
    replaceChildren() { this.children = []; },
    addEventListener(event, fn) { this.listeners[event] = fn; },
    set value(text) { this.text = tag === 'input' ? text.replace(/[\r\n]/g, '') : text; },
    get value() { return this.text ?? ''; },
  });
  const host = el('article');
  host.ownerDocument = { createElement: el };
  let readFails = false, accepted = false, refuse = true, scope = true;
  let resolveDecision;
  const ids = [];
  const calls = [];
  const sb = {
    from(name) {
      assert.equal(name, 'sbuild_quality_deviation_history');
      return { select: () => ({ eq: (key, id) => {
        assert.equal(key, 'checklist_id'); ids.push(id);
        return { order(){ return this; }, limit: async () => readFails ? { error: Error('unavailable') } : {
          data: [
            { id: 'd1', proposed_by: 'other', status: accepted ? 'returned' : 'proposed', reason: accepted ? calls.at(-1).p_reason : '' },
            { id: 'd2', proposed_by: 'other', status: 'proposed' },
          ],
        } };
      } }) };
    },
    async rpc(name, params) {
      assert.equal(name, 'sbuild_review_quality_deviation'); calls.push(params);
      if (refuse === 'delay') return new Promise(resolve => { resolveDecision = resolve; });
      if (refuse === 'false') return { data: false, error: null };
      if (refuse) return { error: Error('refused') };
      accepted = true;
      return { error: null };
    },
  };
  function mount(checklist) {
    const target = el('article'); target.ownerDocument = host.ownerDocument;
    mountQualityDeviations({ sb, host: target, checklist: { id: checklist }, manager: true, actor: 'manager', isCurrent: () => scope });
    return target.children[0];
  }
  const panel = mount('c1');
  const list = panel.children[1];
  const form = () => list.children[0].children[1];
  const reason = () => form().children[0].children[1];
  const open = (target, state) => { target.open = state; return target.listeners.toggle(); };
  const reasonText = 'Перший рядок\n' + 'Довгий другий рядок. '.repeat(30).trimEnd();
  const submit = async () => {
    const current = form();
    await current.onsubmit({ preventDefault() {}, submitter: current.children[2] });
  };

  await open(panel, true);
  assert.equal(reason().tag, 'textarea');
  reason().value = reasonText; reason().listeners.input();
  await submit();
  assert.deepEqual(calls, [{ p_id: 'd1', p_outcome: 'returned', p_reason: reasonText }]);
  assert.equal(reason().value, reasonText);
  assert.equal(form().children[2].disabled, false);
  assert.match(panel.children[3].textContent, /./);

  await open(panel, false);
  readFails = true; await open(panel, true);
  assert.equal(list.children.length, 0);
  readFails = false; await open(panel, false); await open(panel, true);
  assert.equal(reason().value, reasonText);
  assert.equal(list.children[1].children[1].children[0].children[1].value, '');

  const other = mount('c2'); await open(other, true);
  assert.equal(other.children[1].children[0].children[1].children[0].children[1].value, '');
  assert.equal(calls.length, 1);
  refuse = 'false'; await submit();
  assert.equal(reason().value, reasonText);
  assert.equal(form().children[2].disabled, false);
  refuse = 'delay';
  const pending = submit();
  const field = reason();
  field.value = 'Новий текст'; field.listeners.input();
  field.value = reasonText; field.listeners.input();
  readFails = true;
  resolveDecision({error: null}); await pending;
  readFails = false;
  await open(panel, false); await open(panel, true);
  assert.equal(reason().value, reasonText);
  assert.equal(calls.length, 3);

  refuse = false; await submit();
  assert.equal(calls.length, 4);
  assert.equal(calls[3].p_reason, reasonText);
  assert.equal(list.children[0].children.length, 1);
  assert.equal(list.children[0].children[0].style.whiteSpace, 'pre-wrap');
  accepted = false; await open(panel, false); await open(panel, true);
  assert.equal(reason().value, '');
  scope = false; await open(panel, false); await open(panel, true);
  assert.equal(list.children.length, 0);
  assert.ok(ids.includes('c1') && ids.includes('c2'));
});
