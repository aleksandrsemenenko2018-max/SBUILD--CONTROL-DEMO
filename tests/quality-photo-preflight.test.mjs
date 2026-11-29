import test from 'node:test';
import assert from 'node:assert/strict';
import {photoRequirements,missingEvidence} from '../modules/quality-photo-preflight.js';
const base={trade:'water',taskId:'a',workerId:'w'};
const photos=photoRequirements('water').map(({kind},i)=>({kind,id:String(i),taskId:'a',workerId:'w',reviewStatus:'approved'}));
test('all approved evidence accepted',()=>assert.deepEqual(missingEvidence({...base,photos}),[]));
test('missing or unapproved evidence blocks',()=>assert.equal(missingEvidence({...base,photos:photos.map(p=>({...p,reviewStatus:'pending'}))}).length,5));
test('closing task requires independent linked evidence',()=>{
 const closing={closingTaskId:'b',closingWorkerId:'v'};
 assert.equal(missingEvidence({...base,...closing,photos}).length,3);
 const repeats=photos.filter(p=>photoRequirements('water').find(r=>r.kind===p.kind).repeatBeforeClosing).map(p=>({...p,id:'r'+p.id,taskId:'b',workerId:'v',sourceTaskId:'a',sourcePhotoId:p.id}));
 assert.deepEqual(missingEvidence({...base,...closing,photos:[...photos,...repeats]}),[]);
 assert.equal(missingEvidence({...base,...closing,photos:[...photos,...repeats.map(p=>({...p,id:p.sourcePhotoId}))]}).length,3);
});
test('unknown trade rejected',()=>assert.throws(()=>photoRequirements('unknown')));
