import test from 'node:test';
import assert from 'node:assert/strict';
import { reviews,reviewLayer,isReviewedLayerSource } from '../modules/layer-review.js';
import { getMaterialSheetGuide } from '../modules/material-reference.js';

test('scoped layer pins preserve all 20 rules; unavailable or changed source cannot authorize a transition',()=>{
  const held = ['rotband','rotband-finish','uniflott'];
  assert.equal(reviews.length,20);
  assert.equal(new Set(reviews.map(r=>r.id)).size,20);
  assert.deepEqual(reviews.filter(r=>!r.source).map(r=>r.id).sort(),held.sort());
  for(const r of reviews){
    const current=getMaterialSheetGuide(r.id);
    if(!r.source){
      assert.equal(r.sha256,undefined);
      assert.equal(isReviewedLayerSource(r.id,{sha256:'a'.repeat(64),edition:'fake',url:'https://example.invalid/sheet.pdf'}),false);
      assert.equal(reviewLayer(r.id,undefined,[]).status,'unknown');
      continue;
    }
    assert.equal(isReviewedLayerSource(r.id,current),true);
    assert.equal(isReviewedLayerSource(r.id,{...current,sha256:'f'.repeat(64)}),false);
    assert.equal(isReviewedLayerSource(r.id,{...current,edition:'different edition'}),false);
    assert.equal(isReviewedLayerSource(r.id,{...current,url:'http://example.invalid/sheet.pdf'}),false);
    assert.equal(isReviewedLayerSource(r.id,{...current,url:'https://example.invalid/same-hash.pdf'}),false);
    assert.equal(reviewLayer(r.id,undefined,[]).status,'unknown');
  }
  const ct54=reviews.find(r=>r.id==='ct54');
  assert.match(ct54.source,/#page=2$/);
  assert.equal(reviewLayer('ct54',ct54.sha256,[true,true,24,true]).status,'review');
  assert.equal(reviewLayer('ct54',ct54.sha256,[true,false,24,true]).status,'stop');
  assert.equal(reviewLayer('ct54',ct54.sha256,[true,true,23.99,true]).status,'stop');
  assert.equal(isReviewedLayerSource('ct54',{...getMaterialSheetGuide('ct54'),url:'https://example.invalid/ct54.pdf'}),false);
  const ct17=reviews.find(r=>r.id==='ct17');
  assert.match(ct17.title,/not wet-on-wet/);
  assert.equal(reviewLayer('ct17',ct17.sha256,[false,true]).status,'stop');
  assert.equal(reviewLayer('ct17',ct17.sha256,[true,true]).status,'review');
});

test('Farbex handoff waits 24 hours from the last coat, independently of conditional drying time',()=>{
 const id='farbex-acrylic-filler', r=reviews.find(x=>x.id===id);
 assert.match(r.source,/#page=2$/);
 const values=[2,true,true,24,true,true,10,35,80];
 assert.equal(reviewLayer(id,r.sha256,values.with(3,23.9)).status,'stop');
 assert.equal(reviewLayer(id,r.sha256,values.with(3,3)).status,'stop');
 assert.deepEqual(reviewLayer(id,r.sha256,values.with(3,undefined)),{status:'unknown',index:3});
 assert.equal(reviewLayer(id,r.sha256,values.with(2,false)).status,'stop');
 assert.equal(reviewLayer(id,r.sha256,values.with(0,2.01)).status,'stop');
 // Manufacturer application conditions, not drying-time conditions.
 for(const [index,bad] of [[6,9.9],[6,35.1],[7,9.9],[7,35.1],[8,80.1]]){
   assert.equal(reviewLayer(id,r.sha256,values.with(index,bad)).status,'stop');
 }
 for(const index of [6,7,8]) assert.deepEqual(reviewLayer(id,r.sha256,values.with(index,undefined)),{status:'unknown',index});
 assert.equal(reviewLayer(id,r.sha256,values.with(6,35).with(7,10)).status,'review');
 assert.equal(reviewLayer(id,r.sha256,values).status,'review');
 assert.equal(reviewLayer(id,'06bc73edf12829c10b8a9b662227b982ac90da5e18bf907fd9a6c00e6bb7125d',values).status,'unknown');
});
