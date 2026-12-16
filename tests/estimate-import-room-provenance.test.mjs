import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getEstimateImport, saveEstimateImport } from '../modules/estimate-import-api.js';

test('estimate draft RPC preserves explicit room provenance and excludes internal rates', async () => {
  const row = { label: 'Шпаклівка', unit: 'м²', quantity: 12, roomLabel: ' Кімната Б ',
    roomSource: 'Кімната: Кімната Б', workerRate: 3, customerRate: 5, approved: true };
  let saved;
  const client = { async rpc(name, args) {
    if (name === 'sbuild_save_estimate_import') {
      saved = args.p_rows;
      return { data: { version: 1 } };
    }
    assert.equal(name, 'sbuild_get_estimate_import');
    return { data: { rows: saved } };
  } };
  const id = { projectId: 'project', importId: 'draft' };
  await saveEstimateImport(client, { ...id, rows: [row] });
  assert.deepEqual((await getEstimateImport(client, id)).rows, [
    { label: 'Шпаклівка', unit: 'м²', quantity: 12, roomLabel: 'Кімната Б', roomSource: 'Кімната: Кімната Б' },
  ]);
  for (const invalid of [{roomLabel: null}, {roomLabel: ' '}, {roomLabel:'а'.repeat(121)},
    {roomSource:'Кімната\nінша'}, {roomSource: 5}]) {
    await assert.rejects(saveEstimateImport(client, { ...id, rows: [{ ...row, ...invalid }] }), TypeError);
  }
});
