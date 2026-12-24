import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mountQualityDefects } from '../modules/quality-defects.js';

async function verifyGuidanceReset(mountQualityDefects, assert) {
  const children = () => ({
    value: '', textContent: '', items: [], append(...items) { this.items.push(...items); },
    replaceChildren(...items) { this.items = items; }, addEventListener(name, cb) { this[name] = cb; },
  });
  const select = children(), result = children();
  const doc = { createElement: () => children() };
  const guidance = { ownerDocument: doc, querySelector: key => key === 'select' ? select : result };
  const button = {}, status = children(), list = children(), refresh = {};
  const elements = { zone: children(), report: children(), title: children(), description: children() };
  const form = { elements, querySelector: () => button, reset() { for (const field of Object.values(elements)) field.value = ''; } };
  const panel = { ownerDocument: doc, querySelector: q => ({
    '[data-defect-guidance]': guidance, '[data-open-defect]': form, '[role=status]': status,
    '[data-defect-list]': list, '[data-defect-refresh]': refresh,
  })[q] };
  const query = { select() { return this; }, eq() { return this; }, order() { return this; },
    neq() { return this; }, limit() { return this; }, then(callback) { return Promise.resolve({ data: [] }).then(callback); } };
  let fail = true, writes = 0;
  const db = { from: () => query, rpc: async name => {
    if (name !== 'sbuild_open_quality_defect') return { data: [] };
    writes++;
    return fail ? { error: new Error('Synthetic refusal') } : { data: 'synthetic-defect' };
  } };
  const previousOption = globalThis.Option;
  globalThis.Option = class { constructor(text, value) { this.textContent = text; this.value = value; } };
  try {
    const ready = mountQualityDefects(db, panel);
    ready.setScope('synthetic-actor', 'synthetic-project', 'owner');
    panel.open = true;
    await refresh.onclick();
    select.value = 'w112-uncertain-joints';
    select.change();
    assert.equal(result.items.length, 2);
    assert.ok(result.items[1].href.includes('knauf.com'));
    elements.title.value = 'Тестовий дефект';
    const flush = async () => { for(let i=0;i<20;i++) await Promise.resolve(); };
    form.onsubmit({ preventDefault() {} });
    await flush();
    assert.equal(select.value, 'w112-uncertain-joints');
    assert.equal(result.items.length, 2);
    fail = false;
    form.onsubmit({ preventDefault() {} });
    await flush();
    assert.equal(writes, 2);
    assert.equal(elements.title.value, '');
    assert.equal(select.value, '');
    assert.equal(result.items.length, 0);
  } finally {
    if (previousOption === undefined) delete globalThis.Option;
    else globalThis.Option = previousOption;
  }
}

test('a confirmed defect registration clears the previous advice before the next defect, but a refused save preserves it', async () => {
  await verifyGuidanceReset(mountQualityDefects, assert);
});
