import assert from 'node:assert/strict';
import test from 'node:test';
import { reviewReferenceTransfer, checkReferenceTransfer, checkReferenceRollback } from '../scripts/reference-transfer-plan.mjs';

const row = (slug, body = 'Approved reference') => ({ kind: 'technology', slug, title: 'Матеріали', body, approved: true });
test('plans only new approved independent reference records, without touching destination records', () => {
  const shared = row('shared'), existing = row('existing'), incoming = row('incoming');
  const src = [incoming, shared], before = [shared, existing], after = [existing, incoming, shared];
  const plan = reviewReferenceTransfer(src, before);
  assert.equal(plan.allowed, true);
  assert.deepEqual(plan.insert.map(r => r.key), ['technology:incoming']);
  assert.deepEqual(plan.rollback, [{ key: 'technology:incoming', removeOnlyIfHashMatches: plan.insert[0].hash }]);
  assert.equal(checkReferenceTransfer(plan, src, before, after), true);
  assert.equal(checkReferenceRollback(plan, src, before, after, before), true);
  assert.equal(checkReferenceRollback(plan, src, before, after, after), false);
  assert.equal(checkReferenceTransfer(plan, src, before, [incoming, shared]), false);
  assert.equal(checkReferenceTransfer(plan, src, before, [...after, row('unexpected')]), false);
  assert.equal(checkReferenceTransfer({ ...plan, expectedTargetFingerprint: 'forged' }, src, before, after), false);
  assert.equal(plan.insert[0].body, undefined);
});

test('fails the whole plan on conflicts, invalid metadata, nonapproved rows or duplicate keys', () => {
  const src = [row('incoming'), row('shared', 'Differs')], before = [row('shared')];
  const plan = reviewReferenceTransfer(src, before);
  assert.equal(plan.allowed, false);
  assert.equal(plan.conflicts.length, 1);
  assert.deepEqual(plan.insert, []);
  assert.deepEqual(plan.rollback, []);
  assert.equal(checkReferenceTransfer(plan, src, before, before), false);
  assert.throws(() => reviewReferenceTransfer([{...src[0], employee_id: 'not transferable'}], []));
  assert.throws(() => reviewReferenceTransfer([{...src[0], approved: false}], []));
  assert.throws(() => reviewReferenceTransfer([{...src[0], kind: 'financial_record'}], []));
  assert.throws(() => reviewReferenceTransfer([src[0], src[0]], []));
});
