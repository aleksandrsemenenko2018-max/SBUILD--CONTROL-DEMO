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

test('percentage entry allows exact hundredths and includes explicit zero shares', async () => {
  const { percentageBasisPoints } = await import('../modules/brigade-pay.js');
  assert.deepEqual(['40', '30,00', '15', '15', '0'].map(percentageBasisPoints), [4000, 3000, 1500, 1500, 0]);
  for (const invalid of ['', '100.01', '-1', '5.001', '1e2']) assert.throws(() => percentageBasisPoints(invalid));
});
