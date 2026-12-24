import {repairs,repairAdvice} from '../modules/repair-review.js';
import {reviews} from '../modules/layer-review.js';
import assert from 'node:assert/strict';
import test from 'node:test';

for (const [id,phrase] of Object.entries({'ce40':'dry cloth','acryl-putz-st10':'fresh filler','ct48':'unsound','rotband-finish':'220','farbex-acrylic-filler':'wide blade'})){
 test(id+' repair requires a verified edition and matching defect state',()=>{
   const rule=reviews.find(r=>r.id===id);
   assert.ok(repairs.some(([key])=>key===id));
   for(const value of [null,0,'true',false,undefined])assert.equal(repairAdvice(id,rule.sha256,value),null);
   assert.equal(repairAdvice(id,'another edition',true),null);
   if (['rotband-finish'].includes(id)) {
     assert.equal(rule.source,null);
     assert.equal(repairAdvice(id,rule.sha256,true),null);
     assert.equal(repairAdvice(id,'a'.repeat(64),true),null);
     return;
   }
   const action=repairAdvice(id,rule.sha256,true);
   assert.equal(action.source,rule.source);
   assert.ok(action.action.split('|')[2].includes(phrase));
   if (id==='farbex-acrylic-filler') {
     assert.match(action.action.split('|')[2],/Only while the material is fresh/);
     assert.match(action.action.split('|')[2],/If hardened or delaminated, do not use this method/);
   }
 });
}
