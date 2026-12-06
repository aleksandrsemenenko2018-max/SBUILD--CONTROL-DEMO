import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readOwnerWorkReportRates } from '../modules/work-report-rates.js';

test('requires access before any request and rechecks before a legacy fallback', async () => {
  const inaccessible = { rpc() { assert.fail('non-owner request'); } };
  await assert.rejects(readOwnerWorkReportRates(inaccessible, () => false), /змінився/);

  let allowed = true;
  const stale = {
    async rpc() {
      allowed = false;
      return { error: { code: 'PGRST202' } };
    },
    from() { assert.fail('old request fell back under a new profile'); },
  };
  await assert.rejects(readOwnerWorkReportRates(stale, () => allowed), /змінився/);
});

test('uses scoped bounds and paginates only through the owner projection', async () => {
  const seen = [];
  const first = Array.from({ length: 200 }, (_, index) => ({ id: String(index) }));
  const client = { async rpc(name,args,settings) {
    assert.equal(name,'sbuild_owner_work_report_rates');
    assert.deepEqual(settings,{ get:true });
    seen.push(args);
    return { data: args.p_after_id ? [{ id:'200', client_rate:25 }] : first };
  } };
  const rows = await readOwnerWorkReportRates(client,()=>true,{
    projectId:'project',start:'2026-11-23',end:'2026-11-29',
  });
  assert.deepEqual(seen, [
    { p_project_id:'project',p_start:'2026-11-23',p_end:'2026-11-29',p_final_only:true },
    { p_project_id:'project',p_start:'2026-11-23',p_end:'2026-11-29',p_final_only:true,p_after_id:'199' },
  ]);
  assert.equal(rows.length,201);
  assert.equal(rows.at(-1).client_rate,25);
});

test('authorization errors never fall back to direct client rates', async () => {
  const denied = { code:'42501',message:'Director only' };
  await assert.rejects(readOwnerWorkReportRates({
    rpc: async () => ({ error:denied }),
    from() { assert.fail('unexpected legacy read'); },
  },()=>true), error=>error===denied);
});
