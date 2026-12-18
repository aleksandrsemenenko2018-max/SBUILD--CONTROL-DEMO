import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('native PDF preview abandons the pending popup when its source changes', async () => {
  const source = readFileSync(new URL('../modules/upload-safety.js', import.meta.url), 'utf8');
  let requested, closed = 0, objectUrls = 0;
  const destinations = [];
  const open = new Function('window', 'URL', 'setTimeout', source.replace(/^export /gm, '') + '\nreturn openPdfPreview;')(
    { open: () => ({ close() { closed++; }, location: { replace(url) { destinations.push(url); } } }) },
    { createObjectURL() { objectUrls++; return 'blob:local'; } }, () => {});
  const file = { size: 10, slice(start, end) {
    if (end === 5) return { text: () => new Promise(resolve => { requested = resolve; }) };
    return {};
  } };
  let current = true;
  const stale = open(file, 2, () => current);
  current = false;
  requested('%PDF-');
  await stale;
  assert.equal(closed, 1);
  assert.equal(objectUrls, 0);
  assert.deepEqual(destinations, []);

  current = true;
  const active = open(file, 2, () => current);
  requested('%PDF-');
  await active;
  assert.equal(closed, 1);
  assert.deepEqual(destinations, ['blob:local#page=2']);
});
