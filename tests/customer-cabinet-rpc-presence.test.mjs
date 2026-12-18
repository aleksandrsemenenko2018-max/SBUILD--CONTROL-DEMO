import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

function verifyOptionalCabinetCatalog(sql,readMigration,assert){
  const expected = [
    ['public.sbuild_customer_visible_projects()','customer_snapshot_access.sql'],
    ['public.sbuild_customer_report_snapshots(uuid)','customer_snapshot_access.sql'],
    ['public.sbuild_customer_request_projects()','customer_project_requests.sql'],
    ['public.sbuild_customer_hidden_work_projects()','customer_hidden_work_archive.sql'],
    ['public.sbuild_customer_hidden_work_archive(uuid)','customer_hidden_work_archive.sql'],
  ];
  const rows=[...sql.matchAll(/\('([^']+)', '([^']+\.sql)'\)/g)].map(([,signature,migration])=>[signature,migration]);
  assert.deepEqual(rows,expected);
  for(const [signature,file] of rows){
    const [name,args]=signature.slice(0,-1).split('(');
    const definition=readMigration(file);
    const declaration=definition.split('\n').find(line=>line.startsWith('create function '+name+'('));
    assert.equal(declaration,'create function '+name+'('+(args?'p_project_id '+args:'')+')');
    assert.equal(sql.split(signature).length,2,signature+' is listed once as a string, not invoked');
  }
  const body=sql.replace(/^--.*$/gm,'').trim();
  assert.match(body,/^begin read only;/);
  assert.match(body,/case when pg_catalog\.to_regprocedure\(signature\) is null\s+then 'not present' else 'present; verify fingerprint and client role'/);
  assert.match(body,/rollback;$/);
  assert.doesNotMatch(body,/\b(?:grant|revoke|insert|update|delete)\b/i);
}

test('optional customer cabinet catalog check matches the five committed RPC declarations',()=>{
  const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
  verifyOptionalCabinetCatalog(read('../docs/customer-cabinet-rpc-presence.sql'),file=>read('../supabase/staged/'+file),assert);
});
