import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { gateRoots, planStagingGates } from '../scripts/staging-gate-plan.mjs';

const p = JSON.parse(readFileSync(new URL('../supabase/staging-plan.json', import.meta.url), 'utf8'));
test('avoids applying anything on unknown or unverified staging fingerprints', () => {
  const gates=['workReport','customerReport','estimateReview'];
  const empty=planStagingGates(p,gates,{});
  assert.ok(empty.unresolved.length>5);
  assert.deepEqual(empty.candidateFiles,[]);
  assert.equal(empty.writeEnabled,false);
  assert.equal(new Set(empty.checklist.map(x=>x.file)).size,empty.checklist.length);
  assert.ok(empty.checklist.every(x=>p.activation.every(a=>a.file!==x.file)));
  const map=Object.fromEntries(empty.checklist.map(x=>[x.file,'verified']));
  const q=gateRoots.workReport[2];
  map[q]='present-unverified';
  assert.deepEqual(planStagingGates(p,gates,map).candidateFiles,[]);
  map[q]='missing';
  assert.deepEqual(planStagingGates(p,gates,map).candidateFiles,[q]);
});
test('orders missing schema dependencies and rejects conflicts or activation entries', () => {
  const gates=['procurement'];const rows=planStagingGates(p,gates,{}).checklist;
  const map=Object.fromEntries(rows.map(x=>[x.file,'verified']));
  const a='staged/material_request_routing.sql', b='staged/material_request_manual_assignment.sql';
  map[a]='missing';
  assert.ok(planStagingGates(p,gates,map).conflicts.includes(b));
  for (const {file} of rows) {
    if (p.schema.find(entry => entry.file===file).after.some(dep=>map[dep]==='missing')) map[file]='missing';
  }
  const ordered=planStagingGates(p,gates,map).candidateFiles;
  assert.ok(ordered.indexOf(a)>=0 && ordered.indexOf(b)>ordered.indexOf(a));
  assert.throws(()=>planStagingGates(p,gates,{[p.activation[0].file]:'verified'}));
  assert.throws(()=>planStagingGates(p,['prod'],{}));
});
