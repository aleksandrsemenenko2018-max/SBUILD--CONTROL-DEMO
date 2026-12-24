import assert from 'node:assert/strict';
import { test } from 'node:test';
import { identifyMaterialLabel } from '../modules/material-label.js';

test('identifies exact known package wording without inferring variants or arbitrary materials', () => {
  assert.equal(identifyMaterialLabel('Knauf\nRotband Finish').id, 'rotband-finish');
  assert.equal(identifyMaterialLabel('Ceresit CL 152').id, 'cl152');
  assert.equal(identifyMaterialLabel('Ceresit CT 17\nSUPER').state, 'unknown');
  assert.equal(identifyMaterialLabel('Rotband').state, 'unknown');
  assert.equal(identifyMaterialLabel('Ceresit CL 51').state, 'unknown');
  assert.equal(identifyMaterialLabel('Цегла, без етикетки').state, 'unknown');
});

test('preserves barcode evidence and keeps conflicting label evidence unresolved', () => {
  assert.deepEqual(identifyMaterialLabel('4820113531378\nKNAUF ROTBAND').packageSize, '30 кг');
  assert.equal(identifyMaterialLabel('4820113531378\nKNAUF ROTBAND FINISH').state, 'ambiguous');
});

test('different known package sizes of the same product remain ambiguous after OCR', () => {
  assert.deepEqual(identifyMaterialLabel('4003982245694\n4003982245687'),{state:'ambiguous'});
  assert.equal(identifyMaterialLabel('4003982245694\n4003982245694').packageSize,'5 кг');
});

test('wrapped exact Rotband Finish label is never overridden by the standard Rotband barcode', () => {
  assert.equal(identifyMaterialLabel('KNAUF ROTBAND\nFINISH').state, 'unknown');
  assert.deepEqual(identifyMaterialLabel('4820113531378\nKNAUF ROTBAND\nFINISH'), { state: 'ambiguous' });
  assert.equal(identifyMaterialLabel('KNAUF ROTBAND\nFINISH\nPRO').state, 'unknown');
});
