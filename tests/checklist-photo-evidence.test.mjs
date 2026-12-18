import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mountChecklistPhotoLinks } from '../modules/checklist-photo-links.js';

test('unavailable linked photo is not replaced by another photo from the same report', async () => {
  const originalOption = globalThis.Option;
  globalThis.Option = class { constructor(text, value) { this.text = text; this.value = String(value); } };
  try {
    const node = tag => ({
      tag, children: [], attributes: {}, listeners: {}, isConnected: true, value: '',
      setAttribute(name, value) { this.attributes[name] = value; },
      addEventListener(name, handler) { this.listeners[name] = handler; },
      append(...contents) { this.children.push(...contents); },
      replaceChildren(...contents) {
        this.children = contents;
        if (tag === 'select') this.value = contents[0]?.value ?? '';
      },
      get options() { return this.children; },
      get childElementCount() { return this.children.length; },
    });
    const host = node('article');
    host.ownerDocument = { createElement: node };
    const scopeReads = [];
    const rows = {
      sbuild_checklist_item_photos: [
        { item_number: 1, photo_id: 'unavailable-link' },
        { item_number: 2, photo_id: 'confirmed-link' },
      ],
      sbuild_work_photos: [
        { id: 'unlinked', stage: 'after', note: 'Інше новіше фото' },
        { id: 'confirmed-link', stage: 'hidden_before_close', note: 'Підтверджені метадані фото' },
      ],
    };
    const sb = {
      from(table) {
        const query = { select: () => query, eq(key, value) {
          scopeReads.push([table, key, value]); return query;
        }, order: () => query, then: (resolve, reject) =>
          Promise.resolve({ data: rows[table], error: null }).then(resolve, reject),
        };
        return query;
      },
      rpc() { assert.fail('Viewing checklist evidence must not write'); },
    };
    mountChecklistPhotoLinks({
      sb, host, checklist: { id: 'checklist-qa', report_id: 'report-qa' },
      items: [{ text: 'Перший пункт' }, { text: 'Другий пункт' }],
      editable: false, isCurrent: () => true,
    });
    const panel = host.children[0]; panel.open = true; panel.listeners.toggle();
    await new Promise(resolve => setImmediate(resolve));
    const [, list, form, status] = panel.children;
    assert.deepEqual(scopeReads, [
      ['sbuild_checklist_item_photos', 'checklist_id', 'checklist-qa'],
      ['sbuild_work_photos', 'report_id', 'report-qa'],
    ]);
    assert.deepEqual(list.children.map(row => row.textContent), [
      '1. Перший пункт · Фото прив’язано; відомості про нього недоступні.',
      '2. Другий пункт · hidden_before_close · Підтверджені метадані фото',
    ]);
    assert.equal(form.hidden, true);
    assert.equal(status.textContent, '');
  } finally {
    if (originalOption === undefined) delete globalThis.Option;
    else globalThis.Option = originalOption;
  }
});
