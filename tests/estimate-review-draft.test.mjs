import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reviewedDraftRows } from '../modules/estimate-review-draft-ui.js';

const reviewed = {
  label: 'Панелі', kind: 'material', unit: 'm2', quantity: '12.75', approved: true,
  workerRate: '500', customerRate: '800', source: 'Raw source with a price',
  basis: { description: 'Запис XLSX №2: 12,75 m2' },
};

test('keeps only reviewed draft quantity and provenance fields', () => {
  assert.deepEqual(reviewedDraftRows([reviewed, { ...reviewed, approved: false }]), [{
    label: 'Панелі', kind: 'material', unit: 'м²', quantity: 12.75,
    source: 'Запис XLSX №2: 12,75 m2', page: null,
  }]);
  assert.equal(reviewedDraftRows([{ ...reviewed, basis: null, draftSource: 'Підтверджене джерело' }])[0].source,
    'Підтверджене джерело');
});

test('refuses to save unreviewed and malformed rows', () => {
  assert.throws(() => reviewedDraftRows([{ ...reviewed, approved: false }]), /Позначте/);
  for (const invalid of [{ quantity: '-1' }, { quantity: Infinity }, { kind: '' }, { label: '' }, { page: 0 }]) {
    assert.throws(() => reviewedDraftRows([{ ...reviewed, ...invalid }]), /Перевірте/);
  }
});
