import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareDictatedWork } from '../modules/dictated-work-preview.js';

const projectId = 'local-project';
const upperRoom = { id: 'upper-room', project_id: projectId, name: 'Кімната 2', path: 'Поверх 2 / Кімната 2' };
const lowerRoom = { id: 'lower-room', project_id: projectId, name: 'Кімната 2', path: 'Поверх 1 / Кімната 2' };
const storage = { id: 'storage', project_id: projectId, name: 'Комора' };
const outside = { id: 'outside', project_id: 'other-project', name: 'Гараж' };
const paint = { id: 'paint', project_id: projectId, zone_id: upperRoom.id, name: 'Фарбування', unit: 'м²' };
const flooring = { id: 'flooring', project_id: projectId, zone_id: storage.id, name: 'Покриття', unit: 'м.п.' };
const controls = [
  { id: 'inspection', project_id: projectId, zone_id: storage.id, name: 'Контроль', unit: 'шт' },
  { id: 'inspection-lower', project_id: projectId, zone_id: lowerRoom.id, name: 'Контроль', unit: 'шт' },
  { id: 'inspection-outside', project_id: 'other-project', name: 'Контроль', unit: 'шт' },
];
const scope = {
  projectId, zones: [upperRoom, lowerRoom, storage, outside],
  catalog: [paint, flooring, ...controls, { id: 'leaky', name: 'Прихована робота', unit: 'шт' }],
};

test('multiple dictated Ukrainian work lines are matched by exact project room, catalog and quantities', () => {
  const preview = prepareDictatedWork(
    'поверх 2 / кімната 2 — ФАРБУВАННЯ — 12,50 квадратних метрів\n' +
    'Зона Комора робота Покриття обсяг двадцять п’ять погонних метрів; ' +
    'Комора, Контроль, 3 штуки', scope,
  );
  assert.equal(preview.projectId, projectId);
  assert.equal(preview.requiresConfirmation, true);
  assert.deepEqual(preview.lines.map(line => [line.zoneId,line.catalogId,line.quantity,line.unit,line.issues]), [
    [upperRoom.id,paint.id,12.5,'м²',[]], [storage.id,flooring.id,25,'м.п.',[]],
    [storage.id,'inspection',3,'шт',[]],
  ]);
  assert.match(preview.lines[0].source, /12,50 квадратних метрів/);
  assert.equal(preview.lines[0].workText,'ФАРБУВАННЯ');
  assert.equal(preview.lines[0].quantityText,'12,50');
  assert.equal(preview.lines[2].line,3);
});

test('area, linear measures, volume, pieces and sets normalize only explicit units', () => {
  const preview = prepareDictatedWork([
    'Комора | Обсяг | сто двадцять три м³',
    'Комора | Комплектування | одна ціла п’ять десятих комплекти',
    'Комора | Контроль | три кома нуль п’ять шт.',
    'Комора | Покриття | 2 пог. м',
    'Поверх 2 / Кімната 2 | Фарбування | 5 m2',
    'Комора|Покриття|12 метрів',
    'Комора|Контроль|нуль штук',
    'Комора|Контроль|12,505 шт',
  ].join(';'), scope);
  assert.deepEqual(preview.lines.map(line => [line.quantity,line.unit]), [
    [123,'м³'],[1.5,'комплект'],[3.05,'шт'],[2,'м.п.'],[5,'м²'],[12,null],[null,'шт'],[null,'шт'],
  ]);
  assert.ok(preview.lines[5].issues.includes('unit_unrecognized'));
  assert.ok(preview.lines[6].issues.includes('quantity_unrecognized'));
  assert.ok(preview.lines[7].issues.includes('quantity_unrecognized'));
});

test('ambiguous, missing and out-of-project names are preserved for review without guessed mappings', () => {
  const preview = prepareDictatedWork([
    'Кімната 2 | Фарбування | 8 м²',
    'Гараж | Контроль | 3 шт',
    'Комора | Прихована робота | 3 шт',
    'Поверх 2 / Кімната 2 | Фарбування | 2 шт',
    'Комора | Контроль | приблизно 6 шт',
    'Щось зроблено в коморі',
    'Комора | | 3 шт',
  ].join('\n'), scope);
  assert.deepEqual(preview.lines.map(line => line.issues), [
    ['zone_ambiguous'],['zone_unknown'],['catalog_unknown'],['catalog_unit_mismatch'],
    ['quantity_unrecognized'],['structure_unknown'],['work_missing'],
  ]);
  assert.deepEqual(preview.lines[0].zoneCandidates.map(candidate => candidate.id), [upperRoom.id,lowerRoom.id]);
  assert.equal(preview.lines[0].catalogId, null);
  assert.deepEqual(preview.lines[1].zoneCandidates, []);
  assert.deepEqual(preview.lines[2].catalogCandidates, []);
  assert.equal(preview.lines[3].workText, 'Фарбування');
  assert.equal(preview.lines[5].source, 'Щось зроблено в коморі');
});

test('same name and unit in the same scope requires a catalog choice, while another zone never leaks', () => {
  const preview = prepareDictatedWork('Комора: Контроль: дві штуки', {
    ...scope, catalog: [...scope.catalog,{ ...controls[0], id: 'other-local-inspection' }],
  });
  assert.deepEqual(preview.lines[0].issues, ['catalog_ambiguous']);
  assert.deepEqual(preview.lines[0].catalogCandidates.map(candidate => candidate.id), ['inspection','other-local-inspection']);
  assert.equal(preview.lines[0].catalogId, null);
  assert.equal(preview.requiresConfirmation,true);
});

test('missing scope and oversized input are refused rather than truncated', () => {
  assert.throws(() => prepareDictatedWork('Комора | Контроль | 2 шт'), TypeError);
  assert.throws(() => prepareDictatedWork('a'.repeat(12001), scope), RangeError);
  assert.throws(() => prepareDictatedWork(Array(51).fill('Комора | Контроль | 2 шт').join('\n'), scope), RangeError);
  assert.deepEqual(prepareDictatedWork('   \n ', scope), { projectId,requiresConfirmation:true,lines:[] });
});

test('explicit Ukrainian halves remain exact quantities while approximate wording requires review',()=>{
  const preview=prepareDictatedWork([
    'Комора — Покриття — півтора погонного метра',
    'Комора — Покриття — два з половиною погонні метри',
    'Комора — Покриття — близько півтора погонного метра',
    'Комора — Покриття — один або два з половиною погонні метри',
    'Комора — Покриття — півтори погонного метра',
  ].join('\n'),scope);
  assert.equal(preview.requiresConfirmation,true);
  assert.deepEqual(preview.lines.map(({quantity,unit,zoneId,catalogId,issues})=>
    [quantity,unit,zoneId,catalogId,issues]),[
    [1.5,'м.п.','storage','flooring',[]],
    [2.5,'м.п.','storage','flooring',[]],
    [null,'м.п.','storage','flooring',['quantity_unrecognized']],
    [null,'м.п.','storage','flooring',['quantity_unrecognized']],
    [1.5,'м.п.','storage','flooring',[]],
  ]);
});

test('explicit pipe fields preserve punctuation inside dictated work descriptions', () => {
  const preview = prepareDictatedWork('Комора | Контроль: стіна — біля дверей | 2 шт', scope);
  const [row] = preview.lines;
  assert.equal(row.zoneId, 'storage');
  assert.equal(row.workText, 'Контроль: стіна — біля дверей');
  assert.equal(row.quantity, 2);
  assert.equal(row.unit, 'шт');
  assert.equal(row.issues.includes('structure_unknown'), false);
  assert.equal(preview.requiresConfirmation, true);
});
