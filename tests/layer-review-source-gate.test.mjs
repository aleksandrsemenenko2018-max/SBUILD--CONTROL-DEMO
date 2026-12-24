import test from 'node:test';
import assert from 'node:assert/strict';
import { reviews,reviewLayer,isReviewedLayerSource } from '../modules/layer-review.js';
import { getMaterialSheetGuide } from '../modules/material-reference.js';

test('scoped layer pins preserve all 20 rules; unavailable or changed source cannot authorize a transition',()=>{
  const held = ['rotband','rotband-finish','uniflott','farbex-acrylic-filler'];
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
