import test from 'node:test';
import assert from 'node:assert/strict';
import { templates } from '../modules/quality-templates.js';
import { getCatalogWork, listWorkSpecialties, measurePanelBreakers, searchWorkCatalog, workCatalogVersion } from '../modules/work-catalog.js';

test('local catalog reuses existing specialty keys and links reviewed inspection steps', () => {
  const specialties = listWorkSpecialties();
  assert.equal(workCatalogVersion, 'sbuild-work-catalog-v1');
  assert.ok(specialties.some(row => row.id === 'electrical' && row.label === 'Електрика'));
  assert.ok(specialties.some(row => row.id === 'plaster' && row.label === 'Штукатурні роботи'));
  assert.deepEqual(getCatalogWork('plaster.work').inspectionSteps,
    templates.plaster.map((label,index) => ({ order:index+1,label })));
  const panelOperations = getCatalogWork('electrical.panel-installation').operationIds.map(getCatalogWork);
  assert.deepEqual(panelOperations.map(row => [row.id, row.unit]), [
    ['electrical.panel-enclosure','шт'], ['electrical.breaker-count',undefined],
    ['electrical.panel-labeling','шт'], ['electrical.panel-handover','комплект'],
  ]);
  assert.equal(getCatalogWork('electrical.panel-installation').requirement,56);
  assert.equal(getCatalogWork('electrical.breaker-count').requirement,57);
  for (const specialty of specialties.filter(row => row.id !== 'electrical')) {
    const work = getCatalogWork(specialty.id + '.work');
    const operations = work.operationIds.map(getCatalogWork);
    assert.ok(operations.length >= 2);
    assert.ok(operations.every(row => row.specialtyId === specialty.id && row.unit && !row.inspectionSteps.length));
  }
  assert.equal(getCatalogWork('00999999-0000-4000-8000-000000000001'),null);
  for (const row of searchWorkCatalog()) {
    assert.equal(Object.hasOwn(row,'catalog_id'),false);
    assert.equal(Object.hasOwn(row,'worker_rate'),false);
    assert.ok(Object.isFrozen(row) && Object.isFrozen(row.inspectionSteps));
  }
});

test('search supports Ukrainian input, a bounded result and a specific specialty', () => {
  assert.deepEqual(searchWorkCatalog({ query:'  МОНТАЖ,   ЕЛЕКТРОЩИТ ' }).map(row => row.id),
    ['electrical.panel-installation']);
  assert.deepEqual(searchWorkCatalog({ query:'полюсами',specialtyId:'electrical' }).map(row => row.id),
    ['electrical.breaker-count']);
  assert.deepEqual(searchWorkCatalog({ query:'полюсами',specialtyId:'roofing' }),[]);
  assert.deepEqual(searchWorkCatalog({ query:'???' }),[]);
  assert.deepEqual(searchWorkCatalog({ specialtyId:'unknown' }),[]);
  assert.equal(searchWorkCatalog({ limit:1 }).length,1);
  assert.throws(() => searchWorkCatalog({ limit:101 }),RangeError);
});

test('catalog records remain immutable across consumers and do not contain project state', () => {
  const previous = getCatalogWork('electrical.panel-installation');
  const mutableResults = searchWorkCatalog({ specialtyId:'electrical' });
  const originalCount = mutableResults.length;
  mutableResults.pop();
  assert.throws(() => listWorkSpecialties()[0].label = 'Changed',TypeError);
  assert.throws(() => previous.inspectionSteps[0].label = 'Changed',TypeError);
  assert.throws(() => getCatalogWork('electrical.breaker-count').quantityModes.push({ id:'guessed' }),TypeError);
  assert.equal(searchWorkCatalog({ specialtyId:'electrical' }).length,originalCount);
  assert.equal(getCatalogWork('electrical.panel-installation'),previous);
});

test('a device count and a pole count are distinct explicit quantities', () => {
  const deviceGroups = [{ deviceCount:3,polesPerDevice:1 },{ deviceCount:2,polesPerDevice:2 },{ deviceCount:2,polesPerDevice:3 }];
  assert.deepEqual(measurePanelBreakers({ mode:'devices',deviceGroups }),{ mode:'devices',deviceCount:7,quantity:7,unit:'шт' });
  assert.deepEqual(measurePanelBreakers({ mode:'poles',deviceGroups }),{ mode:'poles',deviceCount:7,quantity:13,unit:'полюс' });
  assert.equal(measurePanelBreakers({ mode:'devices',deviceGroups:[{ deviceCount:3 }] }).quantity,3);
});

test('pole count accepts no inferred defaults and quantities must stay integral and bounded', () => {
  for (const input of [
    { mode:'guess',deviceGroups:[{ deviceCount:2 }] },
    { mode:'poles',deviceGroups:[{ deviceCount:2 }] },
    { mode:'poles',deviceGroups:[{ deviceCount:2,polesPerDevice:0 }] },
    { mode:'poles',deviceGroups:[{ deviceCount:2,polesPerDevice:1.5 }] },
    { mode:'poles',deviceGroups:[{ deviceCount:100000,polesPerDevice:100000 }] },
    { mode:'devices',deviceGroups:[{ deviceCount:999999999 },{ deviceCount:1 }] },
    { mode:'devices',deviceGroups:[{ deviceCount:'2' }] },
    { mode:'devices',deviceGroups:[null] },
  ]) assert.throws(() => measurePanelBreakers(input),RangeError);
});
