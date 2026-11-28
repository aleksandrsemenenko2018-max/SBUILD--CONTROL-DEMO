import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allocationKopecks } from '../modules/brigade-pay.js';

test('brigade allocation inputs parse exact kopecks and reject ambiguous values', () => {
  assert.equal(allocationKopecks('12,34'), 1234);
  assert.equal(allocationKopecks('0.01'), 1);
  assert.equal(allocationKopecks(''), 0);
  for (const text of ['-0.02', '0.001', '1e3', '12 345', '9999999999999']) {
    assert.throws(() => allocationKopecks(text));
  }
});
