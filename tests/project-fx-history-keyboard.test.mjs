import assert from 'node:assert/strict';
import test from 'node:test';
import { mountProjectFxHistory } from '../modules/project-fx-history.js';

test('owner quote paging retains keyboard focus and moves only a focused exhausted action', async () => {
  for (const moveFocus of [false, true]) {
    const document = {};
    const pending = [];
    const queries = [];
    let reportVisibility;
    const el = () => ({ attrs: new Map(),
      setAttribute(name, value) { this.attrs.set(name, value); },
      removeAttribute(name) { this.attrs.delete(name); },
      getAttribute(name) { return this.attrs.get(name); },
      addEventListener() {},
      focus() { document.activeElement = this; }
    });
    const load = el(), save = el(), next = el(), status = el(), region = el();
    Object.defineProperty(next, 'hidden', {
      get() { return this._hidden; },
      set(value) {
        this._hidden = value;
        if (value && document.activeElement === this) document.activeElement = null;
        reportVisibility?.();
      },
    });
    const results = {
      rows: [],
      replaceChildren() { this.rows.length = 0; },
      insertRow() {
        const cells = [];
        this.rows.push(cells);
        return {insertCell() { const cell = {}; cells.push(cell); return cell; }};
      },
    };
    const form = {
      elements: {currency: {value: 'EUR'}, date: {value: '2026-12-01'}},
      querySelector: selector => selector === 'button[type=submit]' ? save : load,
      reset() {},
    };
    const panel = {
      ownerDocument: document,
      querySelector: selector => ({form, '[data-fx-next]': next, '[role=status]': status,
        '[data-fx-scroll]': region, tbody: results})[selector],
    };
    const history = mountProjectFxHistory({rpc(name, args, options) {
      queries.push([name, args, options]);
      return new Promise(resolve => pending.push(resolve));
    }}, panel);
    history.setScope('owner-1', 'project-1');
    panel.open = true;
    const quote = revision => ({project_id: 'project-1', currency: 'EUR', quote_currency: 'UAH',
      effective_on: '2026-12-01', revision, uah_per_unit: '40.5', source_label: 'Bank'});
    async function respond(rows) {
      const rendered = new Promise(resolve => { reportVisibility = resolve; });
      pending.shift()({data: rows});
      await rendered;
      reportVisibility = undefined;
    }
    load.onclick();
    await respond(Array.from({length: 30}, (_, i) => quote(61 - i)));
    assert.equal(next.hidden, false);
    next.focus();
    next.onclick();
    assert.equal(next.hidden, false);
    assert.equal(document.activeElement, next);
    assert.equal(next.getAttribute('aria-disabled'), 'true');
    next.onclick();
    assert.equal(queries.length, 2);
    await respond(Array.from({length: 30}, (_, i) => quote(31 - i)));
    assert.equal(document.activeElement, next);
    assert.equal(next.hidden, false);
    assert.equal(next.getAttribute('aria-disabled'), undefined);
    next.onclick();
    const elsewhere = el();
    if (moveFocus) elsewhere.focus();
    await respond([quote(1)]);
    assert.equal(next.hidden, true);
    assert.equal(document.activeElement, moveFocus ? elsewhere : region);
    assert.equal(results.rows.length, 61);
    assert.deepEqual(queries.map(([name, args, options]) => [name, args.p_before_revision, args.p_limit, options.get]), [
      ['sbuild_project_fx_quote_history', undefined, 30, true],
      ['sbuild_project_fx_quote_history', 32, 30, true],
      ['sbuild_project_fx_quote_history', 2, 30, true],
    ]);
  }
});
