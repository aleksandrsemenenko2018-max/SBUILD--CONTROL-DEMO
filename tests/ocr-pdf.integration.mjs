import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { estimateCandidates } from '../modules/pdf-estimate.js';

const run = promisify(execFile);
const script = fileURLToPath(new URL('../scripts/ocr-pdf.mjs', import.meta.url));
const fixtures = fileURLToPath(new URL('./fixtures/', import.meta.url));
const options = { env: { ...process.env, LC_ALL: 'C' }, timeout: 90_000, maxBuffer: 200_000 };

async function temporaryDirectory(testCase) {
  const path = await mkdtemp(join(tmpdir(), 'sbuild-ocr-test-'));
  testCase.after(() => rm(path, { recursive: true, force: true }));
  return path;
}

const output = async (input, destination, language = 'eng') =>
  run(process.execPath, [script, input, destination, '--language', language], options);
const text = async path => (await run('pdftotext', ['-layout', path, '-'], options)).stdout;
async function pageGeometry(path, pages) {
  const { stdout } = await run('pdfinfo', ['-f', '1', '-l', String(pages), path], options);
  const geometry = stdout.split('\n').filter(line => /^Page\s+\d+\s+(size|rot):/.test(line));
  assert.equal(geometry.length, pages * 2);
  return geometry;
}

test('makes a genuinely image-only PDF searchable and feeds estimate extraction', async t => {
  const source = join(fixtures, 'estimate-scan-en.pdf');
  const directory = await temporaryDirectory(t);
  const destination = join(directory, 'searchable estimate.pdf');
  const original = await readFile(source);
  assert.equal((await text(source)).trim(), '');
  await output(source, destination);
  const recognized = await text(destination);
  if (process.platform !== 'win32') assert.equal((await stat(destination)).mode & 0o777, 0o600);
  assert.match(recognized, /Wall plaster\s+12\.50\s+m2/);
  assert.match(recognized, /Paint finish\s+6\.25\s+m2/);
  const estimate = estimateCandidates([{ page: 1, lines: recognized.split('\n') }]);
  assert.deepEqual(estimate.candidates.map(({ label, quantity, unit }) => ({ label, quantity, unit })), [
    { label: 'Wall plaster', quantity: 12.5, unit: 'м²' },
    { label: 'Paint finish', quantity: 6.25, unit: 'м²' }
  ]);
  assert.deepEqual(await pageGeometry(source, 1), await pageGeometry(destination, 1));
  assert.deepEqual(await readFile(source), original);
});

test('retains native text when the same PDF contains a separate scanned page', async t => {
  const directory = await temporaryDirectory(t);
  const source = join(fixtures, 'estimate-mixed-en.pdf');
  const destination = join(directory, 'mixed.pdf');
  const original = await text(source);
  assert.match(original, /Native text 15\.00 m2/);
  assert.doesNotMatch(original, /Wall plaster/);
  await output(source, destination);
  const recognized = (await text(destination)).split('\f');
  assert.match(recognized[0], /Native text 15\.00 m2/);
  assert.doesNotMatch(recognized[0], /Wall plaster/);
  assert.match(recognized[1], /Wall plaster\s+12\.50\s+m2/);
  assert.deepEqual(await pageGeometry(source, 2), await pageGeometry(destination, 2));
});

test('recognizes the Ukrainian scanned fixture when the local language pack is installed', async t => {
  const { stdout } = await run('tesseract', ['--list-langs'], options);
  if (!/^ukr$/m.test(stdout)) {
    assert.notEqual(process.env.SBUILD_OCR_REQUIRE_UKR, '1', 'Ukrainian OCR package must be installed in CI');
    t.skip('Local Ukrainian Tesseract language pack unavailable');
    return;
  }
  const directory = await temporaryDirectory(t);
  const source = join(fixtures, 'estimate-scan-uk.pdf');
  const destination = join(directory, 'text.pdf');
  assert.equal((await text(source)).trim(), '');
  await output(source, destination, 'ukr+eng');
  const recognized = await text(destination);
  assert.match(recognized, /Штукатурка\s+стін\s+12[,.]50/iu);
  assert.match(recognized, /Фарбування\s+стін\s+6[,.]25/iu);
});

test('rejects unsafe or invalid requests without overwriting files', async t => {
  const directory = await temporaryDirectory(t);
  const source = join(fixtures, 'estimate-scan-en.pdf');
  const existing = join(directory, 'retain.pdf');
  const missing = join(directory, 'unused.pdf');
  await writeFile(existing, 'keep this file');
  await assert.rejects(output(source, existing), /вже існує/);
  assert.equal(await readFile(existing, 'utf8'), 'keep this file');
  await assert.rejects(output(source, source), /інший, новий шлях/);
  await assert.rejects(output(existing, missing), /Невірний формат PDF/);
  await assert.rejects(output(source, missing, 'does_not_exist'), /Бракує локальних мовних пакетів/);
  assert.deepEqual(await readdir(directory), ['retain.pdf']);
});

test('warns when a synthetic page with native text and a raster amount skips OCR', async t => {
  // The printed digital title is "Native estimate heading"; the image on the same
  // page contains "Wall plaster 12.50 m2" (confirmed separately by Tesseract).
  const directory = await temporaryDirectory(t);
  const source = join(fixtures, 'estimate-hybrid-page-en.pdf');
  const destination = join(directory, 'hybrid.pdf');
  const original = await readFile(source);
  const { stderr } = await output(source, destination);
  assert.match(stderr, /OCR пропущено на сторінках: 1\./u);
  assert.match(stderr, /растрові дані\s+можуть бути відсутні/u);
  const recognized = await text(destination);
  assert.match(recognized, /Native estimate heading/);
  assert.doesNotMatch(recognized, /Wall plaster 12\.50 m2/);
  assert.deepEqual(await readFile(source), original);
});
