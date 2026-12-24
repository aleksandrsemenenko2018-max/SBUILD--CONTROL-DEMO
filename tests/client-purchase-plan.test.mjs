import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appendClientPurchasePlanRows, normalizeClientPurchasePlan, renderClientPurchasePlan } from '../modules/client-purchase-plan.js';

const plan = [{ description: '  Фарба для стелі  ', quantity: '3.5', unit: 'л', planned_on: '2026-02-02' }];
const report = { project: 'Об’єкт A', period: { start: '2026-01-26', end: '2026-02-01' } };

test('only explicitly client-facing quantities can appear in the purchase plan', () => {
  assert.deepEqual(normalizeClientPurchasePlan(plan), [
    { description: 'Фарба для стелі', quantity: '3.5', unit: 'л', planned_on: '2026-02-02' },
  ]);
  for (const extra of [{ supplier_id: 'internal' }, { unit_price: 10 }, { project_id: 'wrong' }, { worker_id: 'sensitive' }]) {
    assert.throws(() => normalizeClientPurchasePlan([{ ...plan[0], ...extra }]), /поля/);
  }
  for (const invalid of [{ quantity: '-3' }, { planned_on: '2026-02-31' }, { description: ' ' }]) {
    assert.throws(() => normalizeClientPurchasePlan([{ ...plan[0], ...invalid }]), /Вкажіть/);
  }
});

test('the planned purchase section appends without changing billable values or formula cells', () => {
  const subtotal = { formula: 'SUM(I2:I4)', value: 125 };
  const billedRows = [Array(11).fill(''), ['', '', '', '', '', '', '', '', 125, subtotal, '']];
  const output = appendClientPurchasePlanRows(billedRows, report, normalizeClientPurchasePlan(plan));
  assert.equal(output[1][8], 125);
  assert.equal(output[1][9], subtotal);
  assert.match(output[2][5], /Заплановані закупівлі.*не входять/);
  assert.deepEqual(output[3], ['Об’єкт A', '2026-01-26', '2026-02-01', '', '2026-02-02',
    'Фарба для стелі', '3.5', 'л', '', '', '']);
});

test('preview renders a separate labelled section with text only and skips blank plans', () => {
  const doc = {
    createElement(tag) { return { tag, children: [], append(node) { this.children.push(node); } }; },
    createDocumentFragment() { return { tag: 'fragment' }; },
  };
  assert.equal(renderClientPurchasePlan(doc, []).tag, 'fragment');
  const section = renderClientPurchasePlan(doc, normalizeClientPurchasePlan([{ ...plan[0], description: '<b>Назва</b>' }]));
  assert.equal(section.tag, 'section');
  assert.deepEqual(section.children.map(({tag,textContent}) => [tag,textContent]), [
    ['h2','Заплановані закупівлі'], ['p','До суми звіту не входять.'], ['p','2026-02-02 · <b>Назва</b> · 3.5 л'],
  ]);
});
