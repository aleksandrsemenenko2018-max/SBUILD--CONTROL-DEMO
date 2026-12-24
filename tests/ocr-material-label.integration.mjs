import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { readImageText } from '../scripts/local-image-ocr.mjs';
import { identifyMaterialLabel } from '../modules/material-label.js';

const run = promisify(execFile);

test('reads a synthetic package photograph locally and identifies the documented product', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'sbuild-material-ocr-'));
  try {
    const filename = join(directory, 'material.png');
    const fixture = await readFile(new URL('./fixtures/synthetic-material-label.png.b64', import.meta.url), 'utf8');
    await writeFile(filename, Buffer.from(fixture, 'base64'));
    const script = new URL('../scripts/ocr-material-label.mjs', import.meta.url);
    const { stdout } = await run(process.execPath, [script.pathname, filename, '--language', 'eng']);
    const result = JSON.parse(stdout);
    assert.equal(result.state, 'matched');
    assert.equal(result.id, 'cl152');
    assert.equal(result.evidence, 'CERESIT CL 152');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('keeps the brand-only cropped label unresolved after real local OCR', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'sbuild-material-cropped-'));
  try {
    const filename = join(directory, 'cropped.png');
    const fixture = await readFile(new URL('./fixtures/synthetic-material-label-cropped.png.b64', import.meta.url), 'utf8');
    await writeFile(filename, Buffer.from(fixture, 'base64'));
    const text = await readImageText(filename, 'eng');
    assert.match(text, /CERESIT CL/u);
    assert.deepEqual(identifyMaterialLabel(text), { state: 'unknown' });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
