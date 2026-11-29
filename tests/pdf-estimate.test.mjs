import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildReviewedEstimate, estimateCandidates, estimateCsv, estimateMaterialRequirement, positionedLines } from '../modules/pdf-estimate.js';

test('groups PDF text into positional table rows', () => {
  const at = (str, x, y, width) => ({ str, transform: [1, 0, 0, 1, x, y], width });
  assert.deepEqual(positionedLines([
    at('Spec', 20, 100, 30), at('12', 180, 80, 20), at('m²', 205, 80, 20),
    at('Painting', 20, 81, 50), { type: 'markedContent' }
  ]), ['Spec', 'Painting | 12 m²']);
});

test('extracts explicit quantities and labelled rectangles with evidence', () => {
  const { candidates, references } = estimateCandidates([{ page: 4, lines: [
    'Фарбування | 12,5 | м²', 'Матеріал: фарба 5 л', 'Площа стіни | 200 см × 3 м',
    'Переріз 450 мм × 200 мм', 'Специфікація 07', 'Фарбування без розмірів'
  ] }]);
  assert.deepEqual(candidates.map(x => [x.page, x.label, x.quantity, x.unit, x.kind]), [
    [4, 'Фарбування', 12.5, 'м²', 'work'], [4, 'Матеріал: фарба', 5, 'л', 'material'],
    [4, 'Площа стіни', 6, 'м²', 'work']
  ]);
  assert.deepEqual(references.map(x => x.source), ['Переріз 450 мм × 200 мм', 'Специфікація 07']);
});

test('requires review, separates rates, never fills missing values, and escapes CSV formulas', () => {
  const work = { approved: true, page: 1, label: '=test', quantity: 2, unit: 'м²', workerRate: '5', customerRate: '', kind: 'work' };
  const material = { ...work, label: 'Матеріал', kind: 'material', customerRate: '20' };
  const rows = [work, material, { ...work, approved: false }];
  const staff = buildReviewedEstimate(rows, 'worker');
  const customer = buildReviewedEstimate(rows, 'customer');
  assert.deepEqual(staff.map(row => row.amount), [10]);
  assert.deepEqual(customer.map(row => row.amount), [null, 40]);
  assert.ok(!('workerRate' in customer[0]));
  assert.match(estimateCsv(customer), /"'=test";"м²";"2";"";"";"1"/);
  assert.throws(() => buildReviewedEstimate([{ ...work, quantity: 0 }], 'worker'));
});

test('uses explicit material rates and reserve on approved quantities only', () => {
  const work = { label: 'Фарбування', kind: 'work', quantity: 12, unit: 'м²', approved: true };
  const input = { name: 'Фарба', unit: 'л', rate: '0.18', reserve: '10' };
  const material = estimateMaterialRequirement(work, input);
  assert.equal(material.quantity, 2.376);
  assert.equal(material.approved, false);
  assert.equal(material.customerRate, '');
  assert.match(material.source, /12 м² × 0.18 л\/м²/);
  assert.throws(() => estimateMaterialRequirement({ ...work, approved: false }, input));
  assert.throws(() => estimateMaterialRequirement(work, { ...input, rate: '' }));
});

test('reads labelled table columns without confusing rates and amounts with quantities', () => {
  const { candidates } = estimateCandidates([{ page: 3, lines: [
    '№ | Найменування | Од. вим. | Кількість | Ціна | Сума',
    '1 | Плитка | м² | 12,75 | 150 | 1912,50',
    '2 | Підсумок | м² | — | 150 | 1912,50',
    '3 | Кабель | м | 32 | 20 | 640',
    '4 | Матеріал: труба | мм | 20 | 12 | 240'
  ] }]);
  assert.deepEqual(candidates.map(row => [row.label, row.quantity, row.unit]), [
    ['Плитка', 12.75, 'м²'], ['Кабель', 32, 'м']
  ]);
  assert.match(candidates[0].source, /1912,50/);
});

test('derives quantities only for explicitly rectangular schedules with written units', () => {
  const { candidates, references } = estimateCandidates([{ page: 5, lines: [
    'Назва | Розрахунок | Довжина (мм) | Ширина | Висота, м | Кількість',
    'Панелі | Площа прямокутника | 2000 | 80 cm | — | 3',
    'Краї | Периметр прямокутника | 2000 | 80 cm | — | 1',
    'Блоки | Об’єм паралелепіпеда | 2500 | 2 m | 1.25 | 2',
    'Схема без одиниці | Площа прямокутника | 2000 | 80 | — | 1',
    'Непрямокутна деталь | Площа | 2000 | 80 cm | — | 1',
    'Суперечність | Площа прямокутника | 2 м | 80 cm | — | 1'
  ] }]);
  assert.deepEqual(candidates.map(({ label, quantity, unit }) => [label, quantity, unit]), [
    ['Панелі', 4.8, 'м²'], ['Краї', 5.6, 'м'], ['Блоки', 12.5, 'м³']
  ]);
  assert.match(candidates[0].calculation, /Довжина \(мм\)/);
  assert.equal(references.length, 3);
});
