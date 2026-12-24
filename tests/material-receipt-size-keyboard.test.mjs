import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';

const app = readFileSync(new URL('../app.html', import.meta.url), 'utf8');
const start = app.indexOf('e("matMoveForm").onsubmit=async ev=>{');
const source = app.slice(start, app.indexOf('\ne("matBudgetForm").onsubmit', start));

test('oversized receiving receipt returns keyboard focus to the file without a stock operation', async () => {
  const document = {};
  const statuses = [];
  const recorded = [];
  let attachmentsRead = 0;
  let digests = 0;
  let busyTransitions = 0;
  const original = {size: 10485761, async arrayBuffer() { attachmentsRead++; return new ArrayBuffer(0); }};
  const receiptFile = {files: [original], focus() { document.activeElement = this; }};
  const button = {
    set disabled(value) {
      busyTransitions++;
      if (value && document.activeElement === this) document.activeElement = null;
    }
  };
  const form = {elements: {receiptFile}, querySelector: () => button};
  const fields = {
    matMoveForm: form, matProject: {value: 'project-1'}, matZone: {value: 'room-1'},
    matMoveRequest: {value: 'request-1'}
  };
  const draft = {kind:'receipt', material:'Ґрунтовка', unit:'л', qty:'7.5', receipt:'Чек 1'};
  runInNewContext(source, {
    e: id => fields[id], document, user: {id:'owner'}, authEpoch: 1,
    materialRequestVisit: 1, displayedProject: 'project-1',
    FormData: class {
      get(key) { return key === 'receiptFile' ? receiptFile.files[0] : draft[key]; }
      *[Symbol.iterator]() { yield* Object.entries(draft); }
    },
    crypto: {subtle:{async digest() { digests++; return new Uint8Array([0]).buffer; }}},
    translateMaterialStatus: key => statuses.push(key),
    recordInventory: async entry => { recorded.push(entry); return {busy:true}; }
  });
  const submit = () => form.onsubmit({preventDefault() {}, currentTarget: form});
  document.activeElement = button;
  await submit();
  assert.equal(document.activeElement, receiptFile);
  assert.equal(statuses.at(-1), 'receiptSize');
  assert.equal(receiptFile.files[0], original);
  assert.deepEqual(draft, {kind:'receipt', material:'Ґрунтовка', unit:'л', qty:'7.5', receipt:'Чек 1'});
  assert.equal(attachmentsRead, 0);
  assert.equal(digests, 0);
  assert.equal(recorded.length, 0);
  assert.equal(busyTransitions, 0);

  const other = {};
  document.activeElement = other;
  await submit();
  assert.equal(document.activeElement, other);
  assert.equal(recorded.length, 0);

  receiptFile.files = [{...original, size: 10485760}];
  document.activeElement = button;
  await submit();
  assert.equal(attachmentsRead, 1);
  assert.equal(digests, 1);
  assert.equal(recorded.length, 1);
  assert.equal(recorded[0].payload.p_kind, 'receipt');
  assert.equal(recorded[0].payload.p_quantity, 7.5);
  assert.equal(recorded[0].payload.p_request_id, 'request-1');
});
