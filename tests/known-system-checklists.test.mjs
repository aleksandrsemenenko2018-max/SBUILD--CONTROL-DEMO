import { guidanceForDefect } from '../modules/defect-guidance.js';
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

test('CM 9 creates an ordered scoped tile checklist without applying it by default or to another trade',()=>{
 const base=['Базовий огляд'];
 const option=knownChecklistSystems('tiling').find(item=>item.value==='cm9-interior-concrete-wall');
 assert.equal(option.source,'https://datasheets.tdx.henkel.com/CERESIT-CM-9-uk_UA.pdf');
 const checks=composeKnownChecklist('tiling',option.value,base);
 assert.equal(checks.length,6);
 assert.match(checks[0].text,/бетонну стіну.*40 × 40.*від 3%.*за інших умов/);
 assert.match(checks[2].text,/5 хв.*до 2 год.*після|5 хв.*до 2 год.*нанесеним/);
 assert.match(checks[3].text,/не змочувати.*10 мм.*від 2 мм/);
 assert.match(checks[4].text,/20 ± 2 °C.*55 ± 5%.*10 хв.*коротший/);
 assert.match(checks[5].text,/нормальних умов.*48 год.*умови інші/);
 assert.ok(checks.every(item=>item.done===false));
 assert.deepEqual(composeKnownChecklist('tiling','',base),[{text:base[0],done:false}]);
 assert.throws(()=>composeKnownChecklist('flooring',option.value,base),/не відповідає/);
});

test('CR 66 ordered checklist and stopped intercoat defect use one exact manufacturer contract', () => {
  const system=knownChecklistSystems('waterproofing').find(row=>row.value==='cr66-mineral-taped');
  const active=composeKnownChecklist('waterproofing',system.value,['Базові перевірки']);
  assert.equal(active.length,5);
  assert.match(active[3].text,/мокрим по мокрому/);
  assert.throws(()=>composeKnownChecklist('tiling',system.value,['Базові перевірки']),/спеціальності/);
  const interrupted=guidanceForDefect('cr66-dry-intercoat');
  assert.equal(interrupted.source,system.source);
  assert.match(interrupted.action,/не підтверджує спосіб відновлення/);
  assert.match(interrupted.action,/не закривайте/);
});
