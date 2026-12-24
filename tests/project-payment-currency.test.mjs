import assert from 'node:assert/strict';
import { test } from 'node:test';
import { convertRecordedMinor } from '../modules/project-finance-ledger.js';

test('historical payment preview preserves exact minor rounding including halves', () => {
  assert.equal(convertRecordedMinor(1234,'40.12345678'),49512n);
  assert.equal(convertRecordedMinor(1,'1.5'),2n);
  assert.equal(convertRecordedMinor(1,'1.49999999'),1n);
  assert.throws(()=>convertRecordedMinor(0,'40'),/сума/);
  assert.throws(()=>convertRecordedMinor(1,'0.00000001'),/межами/);
  assert.throws(()=>convertRecordedMinor(1234,'40.123456789'),/курс/);
});
