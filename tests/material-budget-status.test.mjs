import { test } from 'node:test';
import assert from 'node:assert/strict';
import { materialBudgetStatus } from '../modules/material-budget-status.js';

test('configured owner budget uses exact cents for threshold, balance and excess', () => {
  assert.equal(materialBudgetStatus('89.99', '100').level, 'normal');
  assert.equal(materialBudgetStatus('90.00', '100').level, 'near');
  assert.match(materialBudgetStatus('90', '100').text, /Досягнуто 90% ліміту/);
  assert.equal(materialBudgetStatus('99.99', '100').level, 'near');
  assert.equal(materialBudgetStatus('100.01', '100').level, 'over');
  assert.match(materialBudgetStatus('100.01', '100').text, /Перевитрата 0.01 грн/);
  assert.equal(materialBudgetStatus('400', null).level, 'none');
  assert.equal(materialBudgetStatus('0', '0').level, 'normal');
  assert.throws(() => materialBudgetStatus('90.001', '100'), /precision/);
});
