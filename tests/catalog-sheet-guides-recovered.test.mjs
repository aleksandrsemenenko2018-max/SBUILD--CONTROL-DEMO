import test from 'node:test';
import assert from 'node:assert/strict';
import {materialReference,getMaterialSheetGuide,searchMaterialDocumentation} from '../modules/material-reference.js';
test('partial recovered catalogue retains exact searchable guide provenance and holds missing',()=>{
  const unknown=['sikafiber-ppm12','farbex-acrylic-filler','rotband','rotband-finish','uniflott','kurt'];
  assert.deepEqual(materialReference.filter(p=>!getMaterialSheetGuide(p.id)).map(p=>p.id),unknown);
  const available=materialReference.filter(p=>getMaterialSheetGuide(p.id));
  assert.equal(available.length,24);
  for(const {id} of available){
    const g=getMaterialSheetGuide(id);
    assert.match(g.sha256,/^[a-f0-9]{64}$/);
    assert.equal(new URL(g.url).protocol,'https:');
    for(const query of [g.sha256,g.sha256.match(/.{8}/g).join(' ')])
      assert.ok(searchMaterialDocumentation(query).some(p=>p.id===id));
  }
  assert.deepEqual(searchMaterialDocumentation('Knauf 00591054').map(p=>p.id),['knauf-polymer-finish']);
  assert.deepEqual(searchMaterialDocumentation('Knauf 00591055'),[]);
  assert.equal(getMaterialSheetGuide('unknown'),null);
});
