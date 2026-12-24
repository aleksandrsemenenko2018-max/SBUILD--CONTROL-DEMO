import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  getEstimateImport, listEstimateImports, listEstimateImportVersions,
  normalizeEstimateImportRows, saveEstimateImport,
} from '../modules/estimate-import-api.js';

const projectId = '00000000-0000-4000-8000-000000000101';
const importId = '00000000-0000-4000-8000-000000000102';
const operationId = '00000000-0000-4000-8000-000000000103';
const metadata = {
  import_id: importId, project_id: projectId, version: 1, title: 'Кошторис',
  created_at: '2026-12-12T00:00:00Z', row_count: 1,
};
const row = { label: 'Штукатурка', unit: 'м²', quantity: 12.5 };
const save = { projectId, importId, operationId, expectedVersion: 0, title: metadata.title, rows: [row] };

test('saves only the requested import fields and allowed row fields', async () => {
  const basis = { ...row, description: 'Рядок XLSX №2' };
  const input = {
    ...row, label: ' Штукатурка ', quantity: '12.50', kind: 'work', page: 2,
    source: 'XLSX', calculation: '12.5 м²', basis: { ...basis, price: 100, approved: true },
    workerRate: 300, customerRate: 350, amount: 4375, approved: true, status: 'approved',
  };
  const calls = [];
  const client = { async rpc(...args) { calls.push(args); return { data: metadata, error: null }; } };

  assert.equal(await saveEstimateImport(client, { ...save, rows: [input] }), metadata);
  assert.deepEqual(calls, [['sbuild_save_estimate_import', {
    p_project_id: projectId, p_import_id: importId, p_operation_id: operationId,
    p_expected_version: 0, p_title: 'Кошторис', p_rows: [{
      ...row, kind: 'work', page: 2, source: 'XLSX', calculation: '12.5 м²', basis,
    }],
  }]]);
  assert.equal(input.approved, true);
  assert.equal(input.basis.price, 100);
});

test('projects latest list, history, latest get and a numbered version to their own RPCs', async () => {
  const calls = [];
  const version = { ...metadata, rows: [row] };
  const responses = [[metadata], [metadata], null, version];
  const client = { async rpc(...args) { calls.push(args); return { data: responses.shift(), error: null }; } };

  assert.deepEqual(await listEstimateImports(client, projectId), [metadata]);
  assert.deepEqual(await listEstimateImportVersions(client, { projectId, importId }), [metadata]);
  assert.equal(await getEstimateImport(client, { projectId, importId }), null);
  assert.equal(await getEstimateImport(client, { projectId, importId, version: 1 }), version);
  assert.deepEqual(calls, [
    ['sbuild_list_estimate_imports', { p_project_id: projectId }],
    ['sbuild_list_estimate_import_versions', { p_project_id: projectId, p_import_id: importId }],
    ['sbuild_get_estimate_import', { p_project_id: projectId, p_import_id: importId }],
    ['sbuild_get_estimate_import', { p_project_id: projectId, p_import_id: importId, p_version: 1 }],
  ]);
});

test('rejects invalid edited rows before sending anything', async () => {
  const client = { async rpc() { assert.fail('Invalid input reached the RPC'); } };
  for (const invalid of [
    { ...row, quantity: 0 }, { ...row, quantity: Infinity }, { ...row, quantity: true },
    { ...row, quantity: '0x10' }, { ...row, label: ' ' }, { ...row, kind: 'other' },
    { ...row, page: 2.5 }, { ...row, source: { price: 1 } },
  ]) {
    await assert.rejects(saveEstimateImport(client, { ...save, rows: [row, invalid] }), /№2/u);
  }
  await assert.rejects(saveEstimateImport(client, { ...save, rows: [] }), /хоча б один/u);
  assert.deepEqual(normalizeEstimateImportRows([{ ...row, kind: '', page: null }]), [
    { ...row, kind: '', page: null },
  ]);
});

test('preserves Supabase errors and leaves retry decisions to the caller', async () => {
  const error = { code: '40001', message: 'estimate_import_version_conflict' };
  let requests = 0;
  const client = { async rpc() { requests += 1; return { data: null, error }; } };
  await assert.rejects(saveEstimateImport(client, save), actual => actual === error);
  assert.equal(requests, 1);
});
