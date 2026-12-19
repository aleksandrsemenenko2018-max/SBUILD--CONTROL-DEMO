import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizePdfPoint, pdfRemarkGeometry, readPdfRemarks } from '../modules/project-pdf-remarks.js';

const pdfId = '00000000-0000-4000-8000-000000000001';
const remarkId = '00000000-0000-4000-8000-000000000002';

test('normalizes coordinates against each displayed rectangle after resize', () => {
  const initial = normalizePdfPoint({ left: 100, top: 20, width: 256, height: 512 }, 164, 404);
  const resized = normalizePdfPoint({ left: 42, top: 10, width: 640, height: 320 }, 202, 250);
  assert.deepEqual(initial, { x: 0.25, y: 0.75 });
  assert.deepEqual(resized, initial);
  assert.deepEqual(normalizePdfPoint({ left: 0, top: 0, width: 10, height: 10 }, 0, 10), { x: 0, y: 1 });
  assert.equal(normalizePdfPoint({ left: 0, top: 0, width: 10, height: 10 }, 11, 10), null);
  assert.equal(normalizePdfPoint({ left: 0, top: 0, width: 0, height: 10 }, 0, 10), null);
});

test('builds normalized point and rectangle variants and rejects empty rectangles', () => {
  const first = { x: 0.63, y: 0.68 };
  const second = { x: 0.25, y: 0.1 };
  assert.deepEqual(pdfRemarkGeometry(first), { ...first, width: null, height: null });
  assert.deepEqual(pdfRemarkGeometry(first, second), { ...second, width: 0.38, height: 0.58 });
  assert.deepEqual(pdfRemarkGeometry(second, first), pdfRemarkGeometry(first, second));
  assert.equal(pdfRemarkGeometry(first, { x: 0.63, y: 0.1 }), null);
  assert.equal(pdfRemarkGeometry(first, { x: -0.2, y: 0.1 }), null);
});

function mockRead(result) {
  const requests = [];
  const db = { from(name) {
    requests.push(['from', name]);
    const query = { then(resolve, reject) { return Promise.resolve(result).then(resolve, reject); } };
    for (const key of ['eq', 'select', 'order', 'limit', 'gt']) query[key] = (...values) => {
      requests.push([key, ...values]);
      return query;
    };
    return query;
  } };
  return { db, requests };
}

test('reads only the registered drawing page and rejects foreign or out-of-bounds records', async () => {
  const row = { id: remarkId, pdf_id: pdfId, page_number: 2, x: '0.23', y: '0.7', width: null, height: null,
    note: '<b>Plain remark</b>', zone_id: null };
  const { db, requests } = mockRead({ data: [
    row, { ...row, page_number: 3 }, { ...row, pdf_id: remarkId }, { ...row, x: '-0.1' },
    { ...row, width: 0.2 }, { ...row, width: 0.8, height: 0.2 },
  ] });
  assert.deepEqual(await readPdfRemarks(db, { pdfId, page: 2 }), [{
    id: remarkId, x: 0.23, y: 0.7, width: null, height: null, note: row.note, zoneId: null,
  }]);
  assert.deepEqual(requests, [
    ['from', 'sbuild_project_pdf_remarks'], ['select', 'id,pdf_id,page_number,x,y,width,height,note,zone_id'],
    ['eq', 'pdf_id', pdfId], ['eq', 'page_number', 2], ['order', 'id'], ['limit', 150],
  ]);
});

test('discards a response after the requester changes source or page', async () => {
  const gate = Promise.withResolvers();
  const { db } = mockRead(gate.promise);
  let current = true;
  const pending = readPdfRemarks(db, { pdfId, page: 2 }, () => current);
  current = false;
  gate.resolve({ error: { message: 'stale request' } });
  assert.deepEqual(await pending, []);
});
