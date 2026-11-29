import test from 'node:test';
import assert from 'node:assert/strict';
import { previewFinanceAdjustment } from '../modules/finance-adjustment-preview.js';

const sample = Object.freeze({
  kind: 'tax', direction: 'cost_increase', method: 'percentage',
  basisDescription: '  Перелік підтверджених матеріалів  ', sourceReference: ' Підстава №8 ',
  basisAmount: '1000,25', ratePercent: '7,1250',
});

test('calculates exact cents from an explicit basis and supplied fractional rate', () => {
  assert.deepEqual(previewFinanceAdjustment(sample), {
    state: 'draft', requiresDirectorApproval: true,
    kind: 'tax', direction: 'cost_increase', method: 'percentage',
    basisDescription: 'Перелік підтверджених матеріалів', sourceReference: 'Підстава №8',
    basisCents: 100025, ratePercent: '7.1250', amountCents: 7127, costImpactCents: 7127,
  });
  assert.equal(previewFinanceAdjustment({ ...sample, basisAmount: '0.05', ratePercent: '10' }).amountCents, 1);
  assert.equal(previewFinanceAdjustment({ ...sample, basisAmount: '0.05', ratePercent: '9.9999' }).amountCents, 0);
});

test('treats a confirmed zero as a draft input without inferring a rate', () => {
  const zero = previewFinanceAdjustment({ ...sample, ratePercent: '0', direction: 'cost_decrease' });
  assert.equal(zero.amountCents, 0);
  assert.equal(zero.costImpactCents, 0);
  assert.equal(previewFinanceAdjustment({ ...sample, basisAmount: '0,00' }).amountCents, 0);
  assert.throws(() => previewFinanceAdjustment({ ...sample, ratePercent: '' }), /ставку/);
  assert.throws(() => previewFinanceAdjustment({ ...sample, basisAmount: ' ' }), /суму/);
});

test('applies the chosen accounting direction to a fixed compensation draft', () => {
  const draft = previewFinanceAdjustment({
    ...sample, kind: 'compensation', direction: 'cost_decrease', method: 'fixed', fixedAmount: '32,50',
    requiresDirectorApproval: false, state: 'approved',
  });
  assert.equal(draft.amountCents, 3250);
  assert.equal(draft.costImpactCents, -3250);
  assert.equal(draft.ratePercent, null);
  assert.equal(draft.basisCents, null);
  assert.equal(draft.state, 'draft');
  assert.equal(draft.requiresDirectorApproval, true);
});

test('requires scope, document basis, accounting classification, and exact plain-decimal entries', () => {
  assert.throws(() => previewFinanceAdjustment({ ...sample, basisDescription: ' ' }), /базу/);
  assert.throws(() => previewFinanceAdjustment({ ...sample, sourceReference: '' }), /документа/);
  assert.throws(() => previewFinanceAdjustment({ ...sample, sourceReference: 'а'.repeat(241) }), /документа/);
  assert.throws(() => previewFinanceAdjustment({ ...sample, kind: 'vat' }), /податок/);
  assert.throws(() => previewFinanceAdjustment({ ...sample, direction: '' }), /впливає/);
  assert.throws(() => previewFinanceAdjustment({ ...sample, method: 'guess' }), /спосіб/);
  for (const invalid of ['5e1', '1,200.00', '1.00001', '-8', '50%']) {
    assert.throws(() => previewFinanceAdjustment({ ...sample, ratePercent: invalid }), /ставку/);
  }
  for (const invalid of ['-1', '1e2', '1 200,00', '1.999']) {
    assert.throws(() => previewFinanceAdjustment({ ...sample, basisAmount: invalid }), /суму/);
  }
});

test('does not silently lose precision or cap configurable percentages at a legal rate', () => {
  assert.equal(previewFinanceAdjustment({ ...sample, basisAmount: '100', ratePercent: '150' }).amountCents, 15000);
  assert.throws(() => previewFinanceAdjustment({
    ...sample, basisAmount: '1000000000000.00', ratePercent: '9999.9999',
  }), /діапазоном/);
});
