import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mountInternalWorkReport } from '../modules/internal-work-report.js';

test('owner internal view and print keep worker rate and accrual separate from customer prices', () => {
  class Element {
    constructor(tag) { this.tag = tag; this.children = []; this.attrs = new Map(); this.style = {}; }
    setAttribute(k,v) { this.attrs.set(k,v); }
    getAttribute(k) { return this.attrs.get(k); }
    removeAttribute(k) { this.attrs.delete(k); }
    get childElementCount() { return this.children.length; }
    append(...args) { this.children.push(...args); }
    replaceChildren(...args) { this.children = args; }
    contains(child) { return this.children.includes(child); }
    add(tag) { const e = new Element(tag); this.append(e); return e; }
    createTHead() { return this.add('thead'); }
    createTBody() { return this.add('tbody'); }
    createTFoot() { return this.add('tfoot'); }
    insertRow() { return this.add('tr'); }
    insertCell() { return this.add('td'); }
  }
  const paper = { head: new Element('head'), body: new Element('body'),
    documentElement: {}, createElement: tag => new Element(tag), importNode: el => el };
  let copies = 0;
  const doc = { documentElement: {}, createElement: tag => new Element(tag),
    addEventListener() {}, querySelectorAll() { return []; },
    defaultView: { open: () => ({ document: paper, focus() {}, print() { copies++; } }) } };
  const selectors = ['[data-internal-work-table]', '[role=status]', '[data-internal-work-print]', '[data-internal-work-context]'];
  const fields = new Map(selectors.map(key => [key, new Element('div')]));
  const panel = { ownerDocument: doc, open: true, querySelector: key => fields.get(key) };
  const handle = mountInternalWorkReport(panel, () => ({ projectId: 'P', actor: 'test-owner', epoch: 1 }));
  const common = { project_id: 'P', status: 'owner_approved', work_date: '2026-11-23', client_rate: '8.00' };
  handle.render({ id: 'P', name: 'Test project' }, [
    { ...common, id: 'A', description: 'Unequal rates', quantity: '2.5', unit: 'м²', worker_rate: '4.12' },
    { ...common, id: 'B', description: 'Unknown rate', quantity: '3', unit: 'шт', worker_rate: null },
    { ...common, id: 'C', description: 'Explicit zero', quantity: '1', unit: 'шт', worker_rate: '0.00' },
    { ...common, id: 'D', description: 'Linear', quantity: '2', unit: 'м.п.', worker_rate: '0.00', client_rate: '0.00' },
    { ...common, id: 'E', description: 'Combined', quantity: '3', unit: 'м²/компл', worker_rate: '0.00', client_rate: '0.00' },
    { ...common, id: 'F', description: 'Volume', quantity: '1.2', unit: 'м³', worker_rate: '0.00', client_rate: '0.00' },
  ]);
  const output = fields.get(selectors[0]);
  const table = output.children[0];
  const head = table.children.find(el => el.tag === 'thead');
  assert.deepEqual(head.children[0].children.map(el => el.colSpan), [4,2]);
  const heading = head.children[1].children;
  assert.equal(heading[2].textContent, 'Ставка виконавця, грн');
  assert.equal(heading[4].textContent, 'Ставка замовника, грн');
  assert.equal(heading[4].style.borderInlineStart, '2px solid currentColor');
  const cols = row => row.children.slice(1).map(el => el.textContent);
  const [a,b,c] = table.children.find(el => el.tag === 'tbody').children.slice(1,4);
  assert.deepEqual(cols(a), ['2.5 м²', '4.12', '10,30 грн', '8.00', '20,00 грн']);
  const unknown = b.children[2].textContent;
  assert.match(unknown, /\S/);
  assert.notEqual(unknown, '0,00 грн');
  assert.deepEqual(cols(b), ['3 шт', unknown, unknown, '8.00', '24,00 грн']);
  assert.deepEqual(cols(c), ['1 шт', '0.00', '0,00 грн', '8.00', '8,00 грн']);
  const total = table.children.find(el => el.tag === 'tfoot').children[0];
  assert.equal(total.children[1].textContent, unknown);
  assert.equal(total.children[3].textContent, '52,00 грн');
  fields.get(selectors[2]).onclick();
  assert.equal(copies, 1);
  const printed = paper.body.children[1];
  assert.notEqual(printed, table);
  const printHead = printed.children.find(el => el.tag === 'thead');
  assert.deepEqual(printHead.children[0].children.map(el => el.colSpan), [7,2]);
  assert.deepEqual(printHead.children[1].children.slice(1,5).map(el => el.textContent),
    ['шт. / м³','Пог. м','м²','Інші одиниці']);
  const printedRows = printed.children.find(el => el.tag === 'tbody').children;
  assert.equal(printedRows[0].children[0].colSpan, 9);
  assert.deepEqual(printedRows.slice(1,7).map(row => row.children.slice(1,5).map(cell => cell.textContent)), [
    ['','','2.5 м²',''], ['3 шт','','',''], ['1 шт','','',''],
    ['','2 м.п.','',''], ['','','','3 м²/компл'], ['1.2 м³','','',''],
  ]);
  assert.deepEqual(printedRows[1].children.slice(5).map(el=>el.textContent), ['4.12','10,30 грн','8.00','20,00 грн']);
  const printedTotal = printed.children.find(el=>el.tag==='tfoot').children[0].children;
  assert.equal(printedTotal[0].colSpan,6);
  assert.deepEqual([printedTotal[1].textContent,printedTotal[3].textContent], [unknown,'52,00 грн']);
  assert.equal(a.children[1].textContent, '2.5 м²');
  assert.equal(a.children.length, 6);
});

test('retrying internal report print clears the previous popup failure', () => {
  class Element {
    constructor(tag) { this.tag = tag; this.children = []; this.attrs = new Map(); this.style = {}; }
    setAttribute(k,v) { this.attrs.set(k,v); }
    getAttribute(k) { return this.attrs.get(k); }
    removeAttribute(k) { this.attrs.delete(k); }
    get childElementCount() { return this.children.length; }
    append(...args) { this.children.push(...args); }
    replaceChildren(...args) { this.children = args; }
    contains(child) { return this.children.includes(child); }
    add(tag) { const e = new Element(tag); this.append(e); return e; }
    createTHead() { return this.add('thead'); }
    createTBody() { return this.add('tbody'); }
    createTFoot() { return this.add('tfoot'); }
    insertRow() { return this.add('tr'); }
    insertCell() { return this.add('td'); }
  }
  const paper = { head: new Element('head'), body: new Element('body'),
    documentElement: {}, createElement: tag => new Element(tag), importNode: el => el };
  let copies = 0;
  let allowPopup = false;
  let onPrint = () => {};
  const doc = { documentElement: {}, createElement: tag => new Element(tag),
    addEventListener() {}, querySelectorAll() { return []; },
    defaultView: { open: () => allowPopup ? ({ document: paper, focus() {}, print() { copies++; onPrint(); } }) : null } };
  const selectors = ['[data-internal-work-table]', '[role=status]', '[data-internal-work-print]', '[data-internal-work-context]'];
  const fields = new Map(selectors.map(key => [key, new Element('div')]));
  const panel = { ownerDocument: doc, open: true, querySelector: key => fields.get(key) };
  let scope = { projectId: 'P', actor: 'test-owner', epoch: 1 };
  const handle = mountInternalWorkReport(panel, () => scope);

  handle.render({ id: 'P', name: 'Test project' }, [
    { id: 'A', project_id: 'P', status: 'owner_approved', work_date: '2026-11-23', description: 'Synthetic',
      quantity: '2.5', unit: 'м²', worker_rate: '4.12', client_rate: '8.00' },
  ]);
  const status = fields.get(selectors[1]);
  const print = fields.get(selectors[2]);
  print.onclick();
  assert.equal(copies, 0);
  assert.equal(status.textContent, 'Не вдалося відкрити друк внутрішнього звіту.');
  allowPopup = true;
  print.onclick();
  assert.equal(copies, 1);
  assert.equal(status.textContent, '');

  allowPopup = false;
  print.onclick();
  allowPopup = true;
  onPrint = () => { status.setAttribute('data-i18n','internalWork.unavailable'); status.textContent = 'Newer status'; };
  print.onclick();
  assert.equal(status.textContent, 'Newer status');

  allowPopup = false;
  print.onclick();
  allowPopup = true;
  onPrint = () => { scope = { ...scope, projectId: 'B' }; };
  print.onclick();
  assert.equal(status.textContent, 'Не вдалося відкрити друк внутрішнього звіту.');
});
