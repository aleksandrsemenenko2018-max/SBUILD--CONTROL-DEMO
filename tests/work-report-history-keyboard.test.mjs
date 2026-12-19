import assert from 'node:assert/strict';
import test from 'node:test';
import { mountWorkReportHistory } from '../modules/work-report-history.js';

test('the last journal page leaves a keyboard continuation and respects deliberate focus movement', async () => {
  for (const [moveFocus, tail] of [[false, [{id: 20, action: 'update'}]], [true, [{id: 20, action: 'update'}]], [false, []]]) {
    let actionVisible;
    const visible = new Promise(resolve => { actionVisible = resolve; });
    const document = {createElement: tag => new Element(tag)};
    class Element {
      children = [];
      attrs = new Map();
      listeners = {};
      isConnected = true;
      constructor(tag) { this.tag = tag; }
      get childElementCount() { return this.children.length; }
      get lastElementChild() { return this.children.at(-1); }
      get hidden() { return this._hidden; }
      set hidden(value) {
        this._hidden = value;
        if (value && document.activeElement === this) document.activeElement = null;
        if (!value && this.tag === 'button') actionVisible();
      }
      set disabled(value) {
        this._disabled = value;
        if (value && document.activeElement === this) document.activeElement = null;
      }
      setAttribute(name, value) { this.attrs.set(name, value); }
      removeAttribute(name) { this.attrs.delete(name); }
      addEventListener(name, listener) { this.listeners[name] = listener; }
      append(...children) { this.children.push(...children); }
      replaceChildren() { this.children.length = 0; }
      focus() { document.activeElement = this; }
    }
    const row = new Element('article');
    row.ownerDocument = document;
    const elsewhere = new Element('input');
    const queries = [];
    let finishPage;
    const finalPage = new Promise(resolve => { finishPage = resolve; });
    const records = Array.from({length: 30}, (_, i) => ({id: 50 - i, action: 'update'}));
    const sb = {from(table) {
      const args = {table};
      return {
        select() { return this; },
        eq(field, value) { Object.assign(args, {field, value}); return this; },
        order() { return this; },
        limit(limit) { args.limit = limit; return this; },
        lt(field, value) { args.older = [field, value]; return this; },
        then(resolve, reject) {
          queries.push(args);
          return (args.older ? finalPage : Promise.resolve({data: records})).then(resolve, reject);
        },
      };
    }};
    mountWorkReportHistory(row, {id: 'report-1'}, {sb, canRead: () => true});
    const [details] = row.children;
    const [, , list, more] = details.children;
    details.open = true;
    details.listeners.toggle();
    await visible;
    assert.equal(list.childElementCount, 30);

    more.focus();
    const pending = more.onclick();
    assert.equal(document.activeElement, more);
    assert.equal(more.attrs.get('aria-disabled'), 'true');
    await more.onclick();
    if (moveFocus) elsewhere.focus();
    finishPage({data: tail});
    await pending;
    assert.equal(more.hidden, true);
    assert.equal(more.attrs.has('aria-disabled'), false);
    assert.equal(list.childElementCount, 30 + tail.length);
    assert.equal(document.activeElement, moveFocus ? elsewhere : list.lastElementChild);
    if (!moveFocus) assert.equal(list.lastElementChild.tabIndex, -1);
    assert.deepEqual(queries, [
      {table: 'sbuild_work_report_history', field: 'report_id', value: 'report-1', limit: 30},
      {table: 'sbuild_work_report_history', field: 'report_id', value: 'report-1', limit: 30, older: ['id', 21]},
    ]);
  }
});
