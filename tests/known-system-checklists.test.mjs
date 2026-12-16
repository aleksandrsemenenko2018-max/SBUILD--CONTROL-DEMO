import assert from 'node:assert/strict';
import { test } from 'node:test';
import { composeKnownChecklist, knownChecklistSystems } from '../modules/known-system-checklists.js';

test('checklist adds only steps from the selected official system, with no inferred system',()=>{
 const base=['Контроль проєкту'];
 const systems=knownChecklistSystems('drywall');
 assert.equal(systems.length,1);
 assert.equal(new URL(systems[0].source).hostname,'knauf.com');
 const items=composeKnownChecklist('drywall','w112',base);
 assert.ok(items[0].text.startsWith('W112:'));
 assert.ok(items.every(item=>item.text!==base[0]));
 assert.ok(items.every(item=>item.done===false));
 assert.deepEqual(composeKnownChecklist('drywall','',base),[{text:base[0],done:false}]);
 assert.throws(()=>composeKnownChecklist('plumbing','w112',base));
 assert.throws(()=>composeKnownChecklist('drywall','unknown',base));
});

test('Baumit MPI 25 keeps the specified interior brick and concrete preparations separate', () => {
  const source = knownChecklistSystems('plaster');
  assert.deepEqual(source.map(item=>item.value),['mpi25-dense-concrete','mpi25-ceramic-brick']);
  assert.ok(source.every(item=>new URL(item.source).hostname==='baumit.ua'));
  const standard=['Нейтральна контрольна перевірка'];
  const concrete=composeKnownChecklist('plaster','mpi25-dense-concrete',standard).map(row=>row.text).join(' ');
  const brick=composeKnownChecklist('plaster','mpi25-ceramic-brick',standard).map(row=>row.text).join(' ');
  assert.match(concrete,/щонайменше 24 год/);
  assert.match(brick,/15 хв/);
  assert.doesNotMatch(brick,/24 год/);
  assert.match(brick,/не переносити їх на газобетон/);
  assert.throws(()=>composeKnownChecklist('plaster','mpi25-l',standard));
});
