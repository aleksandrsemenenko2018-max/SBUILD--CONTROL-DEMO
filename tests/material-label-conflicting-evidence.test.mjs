import assert from 'node:assert/strict';
import { test } from 'node:test';
import { identifyMaterialLabel } from '../modules/material-label.js';

test('known package barcode cannot override an explicit unsupported variant or conflicting net mass', () => {
  const code = '4820113531378';
  const label = 'KNAUF ROTBAND';
  for (const marked of [label+' PRO', 'KNAUF\nROTBAND PRO', label+'\nPRO', 'KNAUF\nROTBAND\nPRO']) {
    assert.deepEqual(identifyMaterialLabel(code+'\n'+marked), {state:'ambiguous'});
    assert.deepEqual(identifyMaterialLabel(marked), {state:'unknown'});
  }
  for (const netMass of ['Маса нетто: 25 кг', 'Масса нетто: 25 кг', 'Net weight 25 kg']) {
    assert.deepEqual(identifyMaterialLabel(code+'\n'+label+'\n'+netMass), {state:'ambiguous'});
  }
  const matched=identifyMaterialLabel(code+'\n'+label+'\nМаса нетто: 30,0 кг');
  assert.equal(matched.state,'matched');
  assert.equal(matched.evidence,code);
  assert.equal(matched.packageSize,'30 кг');
  assert.equal(identifyMaterialLabel(code+'\n'+label+'\nВитрата 25 кг').packageSize,'30 кг');
  assert.equal(identifyMaterialLabel('4003982200822\nМаса нетто: 2 кг').packageSize,'25 м');
  assert.deepEqual(identifyMaterialLabel('Маса нетто: 25 кг'), {state:'unknown'});
});
