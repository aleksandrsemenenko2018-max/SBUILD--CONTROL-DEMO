import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const inventory = read('docs/requirements-inventory.md');
const coverage = read('docs/requirements-coverage.md');

const documentedIds = [...inventory.matchAll(/^\| ([A-Z0-9]+-\d+) \|/gm)].map(match => match[1]);
const rows = coverage.split('\n')
  .filter(line => /^\| [A-Z0-9]+-\d+\b/.test(line))
  .map(line => line.split('|').slice(1, -1).map(cell => cell.trim()));

function linkedPaths(cell) {
  return [...cell.matchAll(/\[[^\]]+\]\((\.\.\/[^)]+)\)/g)].map(match => match[1].slice(3));
}

const npmChecks = JSON.parse(read('package.json')).scripts;
const sqlEntrypoints = [
  'tests/sql/run-isolated.sh',
  'tests/sql/run-concurrency.sh',
  'tests/sql/run-pg-cron-integration.sh',
  'tests/sql/run-scheduler-activation.sh',
  'tests/sql/run-synthetic-load.sh',
];
const sqlHarnesses = sqlEntrypoints.map(read);

function isScheduledTest(path) {
  if (/^tests\/[^/]+\.test\.(?:mjs|cjs)$/.test(path)) {
    return npmChecks.test.includes('tests/*.test.' + path.split('.').at(-1));
  }
  if (/^tests\/[^/]+\.integration\.mjs$/.test(path)) {
    return npmChecks['test:ocr'].includes(path);
  }
  return sqlEntrypoints.includes(path) || sqlHarnesses.some(text => text.includes(path));
}

test('requirement evidence names a current source row and executable tests', () => {
  assert.equal(new Set(documentedIds).size, documentedIds.length, 'source IDs are unique identifiers');
  assert.ok(rows.length > 0, 'evidence map contains scenarios');
  for (const row of rows) {
    assert.equal(row.length, 5, 'expected evidence columns');
    const [labels, , implementation, verification] = row;
    for (const id of labels.split(',').map(value => value.trim())) {
      assert.ok(documentedIds.includes(id), 'Missing requirement ' + id);
    }
    const code = linkedPaths(implementation);
    const checks = linkedPaths(verification);
    assert.ok(code.length && checks.length, 'Missing implementation or verification links: ' + labels);
    for (const path of [...code, ...checks]) {
      assert.ok(existsSync(fileURLToPath(new URL(path, root))), 'Missing evidence file: ' + path);
    }
    for (const path of checks) {
      assert.ok(isScheduledTest(path), 'No test entry point for ' + path);
    }
  }
});

test('master register preserves every indexed source row and owner decision', () => {
  const master = read('docs/requirements-master.md');
  const csv = read('docs/requirements-master.csv');
  const decisions = [...read('docs/owner-dependencies.md').matchAll(/^\| (V0[1-9]) \|/gm)].map(match => match[1]);
  const expected = [...documentedIds, ...decisions];
  const markdownIds = [...master.matchAll(/^\| ([A-Z0-9]+-\d+|V0[1-9]) \|/gm)].map(match => match[1]);
  const csvIds = [...csv.matchAll(/^([A-Z0-9]+-\d+|V0[1-9]),/gm)].map(match => match[1]);
  assert.deepEqual(markdownIds, expected);
  assert.deepEqual(csvIds, expected);
  assert.match(master, /Підтверджені пронумеровані оригінали \| 0 із 383/);
});

test('readiness keeps all 229 technical IDs and the 207 threshold from the baseline', () => {
  const baseline = JSON.parse(read('docs/readiness-baseline.json'));
  const decisions = [...read('docs/owner-dependencies.md').matchAll(/^\| (V0[1-9]) \|/gm)].map(match => match[1]);
  assert.equal(baseline.technicalIds.length, 229);
  assert.equal(baseline.ownerIds.length, 17);
  assert.equal(baseline.target, Math.ceil(229 * 0.9));
  const baselineIds = [...baseline.technicalIds, ...baseline.ownerIds];
  assert.equal(new Set(baselineIds).size, 246);
  const currentIds = new Set([...documentedIds, ...decisions]);
  for (const id of baselineIds) assert.ok(currentIds.has(id), id + ' left the register');

  assert.equal(baseline.revision, '0acab1579f8edbb3b6ac9f6d8861657b0e948160');
  const classifiedIds = [
    ...baseline.technicalIds.map(id => 'technical:' + id),
    ...baseline.ownerIds.map(id => 'owner:' + id),
  ].sort().join('\n');
  assert.equal(createHash('sha256').update(classifiedIds).digest('hex'),
    '83ddc681f26584e796125d98e91b46c1f521be9da2be041ee66f861f4b17d42e',
    'the original technical and owner exclusions must stay in their respective groups');
});
