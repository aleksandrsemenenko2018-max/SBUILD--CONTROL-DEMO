import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createClientReportIdentityAdapter } from '../modules/client-report-identity.js';

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const projectId = id(1), reportId = id(2), precursor = id(3), operationId = id(4);
const readScope = { projectId, reportId };
const readRow = { project_id: projectId, report_id: reportId,
  status: 'confirmed-reference', predecessor_id: precursor };
const adapterFor = (row, error) => createClientReportIdentityAdapter({
  async rpc(name, args) {
    assert.equal(name, 'sbuild_client_report_predecessor');
    assert.deepEqual(args, { p_project_id: projectId, p_report_id: reportId });
    return { data: Array.isArray(row) ? row : [row], error };
  }
});

test('only exact authoritative identity or explicit none is shown', async () => {
  assert.deepEqual(await adapterFor(readRow).read(readScope), { status: 'confirmed-reference', reportId: precursor });
  const none = { ...readRow, status: 'confirmed-none', predecessor_id: null };
  assert.deepEqual(await adapterFor(none).read(readScope), { status: 'confirmed-none' });
  for (const row of [[readRow,readRow], [], { ...readRow, project_id: id(5) },
    { ...readRow, report_id: id(6) }, { ...readRow, predecessor_id: reportId },
    { ...readRow, status: 'unavailable', predecessor_id: null },
    { ...none, predecessor_id: precursor }]) {
    assert.deepEqual(await adapterFor(row).read(readScope), { status: 'unavailable' });
  }
  assert.deepEqual(await adapterFor(readRow, new Error('unauthorized')).read(readScope), { status: 'unavailable' });
});

test('no inferred write, replay carries exactly the same operation, cancellation requires exact acknowledgement', async () => {
  const calls = [];
  const adapter = createClientReportIdentityAdapter({ async rpc(...args) {
    calls.push(args);
    return { data: reportId };
  } });
  const issue = { projectId, start: '2025-06-15', end: '2025-06-22', operationId };
  await assert.rejects(adapter.issue(issue), TypeError);
  await assert.rejects(adapter.issue({ ...issue, selection: { kind: 'overlap-match', reportId: precursor } }), TypeError);
  assert.deepEqual(calls, []);
  const explicit = { ...issue, selection: { kind: 'explicit-reference', reportId: precursor } };
  assert.equal(await adapter.issue(explicit), reportId);
  assert.equal(await adapter.issue(explicit), reportId);
  assert.deepEqual(calls.slice(0,2), Array(2).fill(['sbuild_issue_client_report_identity', {
    p_project_id: projectId, p_start: issue.start, p_end: issue.end, p_operation_id: operationId,
    p_predecessor_id: precursor, p_confirm_none: false
  }]));
  assert.equal(await adapter.cancel(readScope), reportId);
  await assert.rejects(adapter.cancel({ projectId, reportId: precursor }), /not confirmed/);
});
