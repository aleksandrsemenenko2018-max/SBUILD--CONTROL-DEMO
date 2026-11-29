import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeRequestProgress } from '../modules/material-request-progress.js';

test('distinguishes a partial delivery from an overrun and preserves missing facts', () => {
  const request = { quantity: '10', unit: 'кг' };
  assert.match(describeRequestProgress(request, { received_quantity: '7.5', issued_quantity: '4' }), /До надходження: 2,5 кг/);
  assert.match(describeRequestProgress(request, { received_quantity: 12, issued_quantity: 11 }), /Понад заявку надійшло: 2 кг.*Понад заявку видано: 1 кг/);
  assert.equal(describeRequestProgress(request, undefined), '');
  assert.equal(describeRequestProgress(request, { received_quantity: null, issued_quantity: 0 }), '');
});
