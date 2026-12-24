import test from 'node:test';
import assert from 'node:assert/strict';
import {materialReference,getMaterialSheetGuide,searchMaterialDocumentation} from '../modules/material-reference.js';
test('partial recovered catalogue retains exact searchable guide provenance and holds missing',()=>{
  const unknown=['rotband','rotband-finish','uniflott','kurt'];
  assert.deepEqual(materialReference.filter(p=>!getMaterialSheetGuide(p.id)).map(p=>p.id),unknown);
  const available=materialReference.filter(p=>getMaterialSheetGuide(p.id));
  assert.equal(available.length,26);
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

test('fresh exact SikaFiber and Farbex source cards preserve their specific product and edition',()=>{
 const ids=query=>searchMaterialDocumentation(query).map(p=>p.id);
 const s=getMaterialSheetGuide('sikafiber-ppm12');
 assert.equal(s.edition,'03/2026 · 02.02');
 assert.equal(s.url,'https://ukr.sika.com/dms/getdocument.get/d1c1398e-bd7b-4269-9b8f-a717a589c151/sikafiber_ppm-12.pdf');
 assert.equal(s.sha256,'6df42ecb826c292ca59d587acb7087dab728b8d229a9275afaf157dac059a8e3');
 assert.deepEqual(ids('SikaFiber PPM12'),['sikafiber-ppm12']);
 assert.deepEqual(ids(s.sha256),['sikafiber-ppm12']);
 assert.deepEqual(ids('SikaFiber PPM13'),[]);
 const f=getMaterialSheetGuide('farbex-acrylic-filler');
 assert.equal(f.edition,'16.02.2024');
 assert.equal(f.url,'https://my.farbex.ua/ru/portal/pdfgen/31?download=true&lang=ua');
 assert.equal(f.sha256,'8daea7dcb2fefac7f36ae3d4ff96d700b47070e107d570320c622e469686b44d');
 assert.match(f.instruction,/24 години після останнього шару/);
 assert.deepEqual(ids(f.sha256),['farbex-acrylic-filler']);
});
