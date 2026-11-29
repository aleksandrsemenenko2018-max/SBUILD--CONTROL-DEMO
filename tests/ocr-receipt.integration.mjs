import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';

const run = promisify(execFile);

test('reads a synthetic financial receipt locally and extracts explicit totals', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'sbuild-receipt-ocr-'));
  try {
    const filename = join(directory, 'receipt.png');
    const fixture = await readFile(new URL('./fixtures/synthetic-receipt.png.b64', import.meta.url), 'utf8');
    await writeFile(filename, Buffer.from(fixture, 'base64'));
    const script = new URL('../scripts/ocr-receipt.mjs', import.meta.url);
    const { stdout } = await run(process.execPath, [script.pathname, filename, '--language', 'eng']);
    const result = JSON.parse(stdout);
    assert.equal(result.status, 'review_required');
    assert.deepEqual(result.candidates.total, { currency: 'EUR', minor: 12000 });
    assert.deepEqual(result.issues, []);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
