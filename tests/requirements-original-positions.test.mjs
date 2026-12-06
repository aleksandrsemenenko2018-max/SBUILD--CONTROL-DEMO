import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const columns = [
  'position', 'original_id', 'original_text', 'original_block', 'primary_source',
  'matched_reconstructed_id', 'implementation_evidence', 'acceptance_evidence', 'verified_implementation_status',
];

test('original evidence ledger preserves all 383 empty positions for the source-unavailable snapshot', () => {
  const csv = readFileSync(new URL('../docs/requirements-original-positions.csv', import.meta.url), 'utf8');
  const rows = csv.trimEnd().split('\n');
  assert.equal(rows.shift(), columns.join(','));
  assert.equal(rows.length, 383);
  for (const [index, row] of rows.entries()) {
    const [position, ...originalEvidence] = row.split(',');
    assert.equal(position, String(index + 1));
    assert.deepEqual(originalEvidence, Array(columns.length - 1).fill(''));
  }
});
