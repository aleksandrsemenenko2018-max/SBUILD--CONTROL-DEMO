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

test('reference transfer and rollback reject changes to exact stored text', () => {
  const selected = {...row('incoming', 'First\nSecond'), title: 'Синтетичний тест Café'};
  const before = [row('existing')];
  const after = [...before, selected];
  const plan = reviewReferenceTransfer([selected], before);
  assert.equal(checkReferenceTransfer(plan, [selected], before, after), true);
  assert.equal(checkReferenceRollback(plan, [selected], before, after, before), true);

  for (const edited of [
    {...selected, body: 'First\r\nSecond'},
    {...selected, title: 'Синтетичний тест Cafe\u0301'},
  ]) {
    assert.equal(reviewReferenceTransfer([selected], [edited]).allowed, false);
    assert.equal(checkReferenceTransfer(plan, [selected], before, [...before, edited]), false);
    assert.equal(checkReferenceRollback(plan, [selected], before, [...before, edited], before), false);
  }
});

test('reference transfer refuses a destination size it could not verify or roll back', () => {
  const below = Array.from({ length: 4999 }, (_, i) => row('existing-' + i));
  const incoming = row('incoming');
  const full = [...below, incoming];
  assert.throws(() => reviewReferenceTransfer([row('overflow')], full), /destination.*5000/i);

  const plan = reviewReferenceTransfer([incoming, below[0]], below);
  assert.equal(plan.allowed, true);
  assert.deepEqual(plan.insert.map(item => item.key), ['technology:incoming']);
  assert.equal(checkReferenceTransfer(plan, [incoming, below[0]], below, full), true);
  assert.equal(checkReferenceRollback(plan, [incoming, below[0]], below, full, below), true);

  const noChanges = reviewReferenceTransfer([incoming], full);
  assert.equal(noChanges.allowed, true);
  assert.deepEqual(noChanges.insert, []);
  assert.equal(checkReferenceTransfer(noChanges, [incoming], full, full), true);
});

test('refuses reference text PostgreSQL cannot store before making a transfer plan', () => {
  const clean = { ...row('incoming'), title: 'Порада', body: 'Éтап 1\r\nКрок 2' };
  for (const field of ['title', 'body']) {
    const invalid = { ...clean, [field]: clean[field] + '\u0000tail' };
    assert.throws(() => reviewReferenceTransfer([invalid], []), /NUL/);
    assert.throws(() => reviewReferenceTransfer([], [invalid]), /NUL/);
  }
  const plan = reviewReferenceTransfer([clean], []);
  assert.equal(checkReferenceTransfer(plan, [clean], [], [clean]), true);
});


test('reference import rejects unmatched UTF-16 units but preserves complete supplementary characters', () => {
  const valid = {...row('unicode-supplementary'),body:'Synthetic reference 😀'};
  const plan = reviewReferenceTransfer([valid], []);
  assert.equal(checkReferenceTransfer(plan, [valid], [], [valid]), true);
  for (const invalid of [{...valid,title:'Synthetic '+String.fromCharCode(0xD800)},
    {...valid,body:String.fromCharCode(0xDC00)+' reference'}]) {
    assert.throws(() => reviewReferenceTransfer([invalid], []), /well-formed Unicode/);
    assert.throws(() => reviewReferenceTransfer([], [invalid]), /well-formed Unicode/);
  }
});
