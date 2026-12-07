import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';

const columns = [
  'position', 'original_id', 'original_text', 'original_block', 'primary_source',
  'matched_reconstructed_id', 'implementation_evidence', 'acceptance_evidence', 'verified_implementation_status',
  'test_evidence', 'next_action_or_evidence',
];

const quote = field => /[",\n]/.test(field) ? '"' + field.replaceAll('"', '""') + '"' : field;

test('the ledger preserves original numbering, wording and blocks for received source rows', () => {
  const csv = readFileSync(new URL('../docs/requirements-original-positions.csv', import.meta.url), 'utf8');
  const rows = csv.trimEnd().split('\n');
  assert.equal(rows.shift(), columns.join(','));
  assert.equal(rows.length, 383);

  const sources = ['requirements-source-owner-001-040.txt', 'requirements-source-owner-041-066.txt', 'requirements-source-owner-067-084.txt', 'requirements-source-owner-085-100.txt', 'requirements-source-owner-101-120.txt', 'requirements-source-owner-121-146.txt', 'requirements-source-owner-147-175.txt', 'requirements-source-owner-176-193.txt', 'requirements-source-owner-194-213.txt', 'requirements-source-owner-214-240.txt', 'requirements-source-owner-241-265.txt', 'requirements-source-owner-266-274.txt', 'requirements-source-owner-275-301.txt', 'requirements-source-owner-302-327.txt', 'requirements-source-owner-328-339.txt', 'requirements-source-owner-340-362.txt', 'requirements-source-owner-363-383.txt'];
  const originals = new Map();
  for (const sourceName of sources) {
    const source = readFileSync(new URL('../docs/' + sourceName, import.meta.url), 'utf8');
    let block;
    for (const [index, line] of source.split('\n').entries()) {
      if (line.startsWith('Блок ')) block = line;
      const match = /^(\d+)\. (.+)$/.exec(line);
      if (!match) continue;
      const [, id, wording] = match;
      assert.ok(block);
      assert.equal(originals.has(id), false);
      originals.set(id, [id, wording, block, sourceName + ':' + (index + 1)].map(quote).join(','));
    }
  }
  assert.deepEqual([...originals.keys()], Array.from({ length: 383 }, (_, index) => String(index + 1)));
  const exportRows = readFileSync(new URL('../docs/requirements-original-383.csv', import.meta.url), 'utf8').trimEnd().split('\n');
  assert.deepEqual(exportRows, [columns.slice(1, 5).join(','), ...originals.values()]);
  const blockHeaders = sources.flatMap(name => readFileSync(new URL('../docs/' + name, import.meta.url), 'utf8')
    .split('\n').filter(line => line.startsWith('Блок ')));
  assert.equal(blockHeaders.length, 18);
  blockHeaders.forEach((heading, index) => assert.match(heading, new RegExp('^Блок ' + (index + 1) + '\\. ')));
  for (const [index, row] of rows.entries()) {
    const position = String(index + 1);
    const original = originals.get(position);
    if (original) {
      assert.ok(row.startsWith(position + ',' + original + ','));
      const remainder = row.slice((position + ',' + original + ',').length);
      const fields = [...(',' + remainder).matchAll(/,(?:"((?:[^"]|"")*)"|([^,]*))/g)]
        .map(match => match[1]?.replaceAll('""', '"') ?? match[2]);
      assert.equal(fields.length, 6);
      const [, code, acceptance, status, tests, note] = fields;
      assert.ok(note);
      assert.ok(['ще треба реалізувати', 'працює ізольовано', 'прийнято на стенді'].includes(status));
      for (const link of [code, tests].filter(Boolean).flatMap(value => value.split(' ; '))) {
        if (/^(?:[\w-]+[.]html|(?:modules|tests|docs|supabase|scripts)\/[\w./-]+)$/.test(link)) {
          assert.ok(!link.split('/').some(segment => segment === '..' || segment === '.'));
          assert.ok(statSync(new URL('../' + link, import.meta.url)).isFile());
          continue;
        }
        assert.match(link, /^https:\/\/github\.com\/aleksandrsemenenko2018-max\/SBUILD--CONTROL-DEMO\/blob\/(?:17092c5dadc814c21bf24522f416b0d755ef23b5|19159e7294506738af92e814f4bcc91372438b01)\/[\w./-]+$/);
      }
      if (status === 'працює ізольовано') assert.ok(code && tests);
      if (status === 'прийнято на стенді') assert.ok(acceptance);
    } else {
      assert.equal(row, [position, ...Array(columns.length - 1).fill('')].join(','));
    }
  }
});
