import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewLayer,reviews} from '../modules/layer-review.js';

const examples={
 'baumit-mpi25':[true,true,24,8,true],ct325:[10,true,true],
 'caparol-latex-satin-20':[true,true,4,true],'jutafol-d140':[true,true,true],
 'jutadach-135':[true,true,-40],'homeseal-lds-100':[true,true],
 ct48:[true,true,72,true],ct54:[true,true,24,true],ct19:[true,true,4,true],ct16:[true,true,true],
 ct17:[true,true],rotband:[true,true,15],'rotband-finish':[true,true,3],
 'acryl-putz-st10':[true,1],'farbex-acrylic-filler':[2,true,true,true],
 uniflott:[true,true],'knauf-w111':[true,400],'knauf-d112':[true,true,400],
 ce40:[true,24,true,true],'unifit-035':[true,true]
};
for(const [id,ok] of Object.entries(examples))test(id+' documented handoff, defect, missing evidence and changed reference',()=>{
 const rule=reviews.find(r=>r.id===id);
 if (['rotband','rotband-finish','uniflott','farbex-acrylic-filler'].includes(id)) {
   assert.equal(rule.source,null);
   assert.equal(reviewLayer(id,rule.sha256,ok).status,'unknown');
   assert.equal(reviewLayer(id,'a'.repeat(64),ok).status,'unknown');
   return;
 }
 assert.match(rule.source,/^https:.*#page=\d+$/);
 assert.match(rule.sha256,/^[a-f0-9]{64}$/);
 const check=values=>reviewLayer(id,rule.sha256,values);
 assert.equal(check(ok).status,'review');
 assert.equal(reviewLayer(id,'old',ok).status,'unknown');
 for(const [i,value] of ok.entries()){
   for(const missing of [null,undefined,'',String(value),NaN,Infinity]){
     assert.deepEqual(check(ok.with(i,missing)),{status:'unknown',index:i});
   }
   const bad=typeof value==='boolean'?[false]:[rule.checks[i][1]-1,...(rule.checks[i][2]==null?[]:[rule.checks[i][2]+1])];
   for(const n of bad){
     const result=check(ok.with(i,n));
     assert.equal(result.status,'stop');assert.equal(result.index,i);
     assert.equal(result.action.split('|').length,3);
   }
 }
});
test('no substitution of time, thickness or substrate across products',()=>{
 const run=(id,values)=>reviewLayer(id,reviews.find(r=>r.id===id)?.sha256,values).status;
 assert.equal(run('ct48',examples.ct54),'stop');
 assert.equal(run('ct19',[true,true,3.99,true]),'stop');
 assert.equal(run('rotband-finish',[true,true,3.01]),'unknown');
 assert.equal(run('knauf-d112',[true,true,399]),'stop');
 assert.equal(run('ce40',[true,121,true,true]),'stop');
 assert.equal(run('unknown',examples.ct54),'unknown');
});
