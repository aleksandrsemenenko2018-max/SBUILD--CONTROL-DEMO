import assert from 'node:assert/strict';
import test from 'node:test';
import { requiredPrivateChecks, reviewPrivateEvidence } from '../scripts/review-private-release-evidence.mjs';
const base={version:1,gitSha:'1'.repeat(40),artifactSha256:'2'.repeat(64),syntheticOnly:true,targetKind:'private-staging'};
const smokeId='synthetic-role-login-and-revocation';
const expectedAppOrigin='https://private-app.example';
const physicalOwner={deviceKind:'physical',deviceEvidenceRef:'qa/device-install-record',ownerDecision:'accepted',ownerDecisionRef:'qa/owner-decision-record'};
const fileClasses=['work-photo','question-attachment','purchase-receipt','project-drawing']
 .map(fileClass=>({fileClass,status:'reopened',evidenceRef:'qa/reopen-'+fileClass}));
const matchedRestore={databaseCheckpointSha256:'3'.repeat(64),storageCheckpointSha256:'3'.repeat(64),
 databaseDumpSha256:'4'.repeat(64),storageManifestSha256:'5'.repeat(64),matchedPrivateBuckets:4,exactStorageBytes:true,fileClasses};
const httpsBaseline={approvedPrivateOrigin:true,transport:'https',auth:'managed',storage:'managed',
 sessionsEvidenceRef:'qa/private-synthetic-sessions',
 sessions:Array.from({length:20},(_,index)=>({sampleId:'sample-'+index.toString().padStart(2,'0'),
  completed:true,durationMs:150+index}))};
function pass(id,scope='private-staging'){
 return {id,scope,status:'pass',gitSha:base.gitSha,artifactSha256:base.artifactSha256,
  verifiedAt:'2026-12-16T10:21:00Z',evidenceRef:'qa/evidence-001',
  ...(id===smokeId?{appOrigin:expectedAppOrigin}:{}),
  ...(id==='approved-private-https-load'?{httpsLoad:httpsBaseline}:{}),
  ...(id==='owner-device-acceptance'?{ownerDevice:physicalOwner}:{}),
  ...(id==='matching-database-and-four-bucket-restore'?{restore:matchedRestore}:{})};
}

test('mock/isolated evidence never establishes a full release or private acceptance',()=>{
 const [first,second]=requiredPrivateChecks;
 const result=reviewPrivateEvidence({...base,checks:[pass(first,'mock'),pass(second)]});
 assert.deepEqual(result.accepted,[second]);
 assert.equal(result.pending.length,requiredPrivateChecks.length-1);
 assert.equal(result.pending[0].reason,'not private staging evidence');
 assert.equal(result.productionApproved,false);
 assert.equal(result.allPrivateGatesRecorded,false);
});

test('only exact artifact evidence can close the checklist and cannot approve production',()=>{
 const checks=requiredPrivateChecks.map(id=>pass(id,id==='owner-device-acceptance'?'device':'private-staging'));
 assert.equal(reviewPrivateEvidence({...base,checks},{expectedAppOrigin}).allPrivateGatesRecorded,true);
 assert.equal(reviewPrivateEvidence({...base,checks},{expectedAppOrigin}).productionApproved,false);
 assert.throws(()=>reviewPrivateEvidence({...base,checks:[{...checks[0],gitSha:'3'.repeat(40)}]}));
 assert.throws(()=>reviewPrivateEvidence({...base,checks:[checks[0],checks[0]]}));
 assert.throws(()=>reviewPrivateEvidence({...base,checks:[{...checks[0],evidenceRef:'password is...'}]}));
 assert.throws(()=>reviewPrivateEvidence({...base,checks:[{...checks[0],verifiedAt:'2026-02-30T10:21:00Z'}]}));
 assert.throws(()=>reviewPrivateEvidence({...base,targetKind:'production',checks}));
});

test('HTTPS browser results and emulation cannot satisfy final owner-device acceptance',()=>{
 const id='owner-device-acceptance';
 const physical=physicalOwner;
 for(const record of [{...pass(id),ownerDevice:physical},{...pass(id,'device'),ownerDevice:undefined},
  {...pass(id,'device'),ownerDevice:{...physical,deviceKind:'emulated'}},
  {...pass(id,'device'),ownerDevice:{...physical,ownerDecision:'pending'}},
  {...pass(id,'device'),ownerDevice:{...physical,ownerDecisionRef:physical.deviceEvidenceRef}}]){
  const result=reviewPrivateEvidence({...base,checks:[record]});
  assert.ok(!result.accepted.includes(id));
  assert.equal(result.pending.find(row=>row.id===id).reason,'physical device and owner decision evidence required');
 }
 const result=reviewPrivateEvidence({...base,checks:[{...pass(id,'device'),ownerDevice:physical}]});
 assert.deepEqual(result.accepted,[id]);
 assert.equal(result.productionApproved,false);
});

test('private restore gate requires both independently recorded parts of the same checkpoint',()=>{
 const id='matching-database-and-four-bucket-restore';
 const restore=matchedRestore;
 const record=pass(id);
 for(const invalid of [undefined,{...restore,storageCheckpointSha256:'6'.repeat(64)},
   {...restore,matchedPrivateBuckets:3},{...restore,storageManifestSha256:undefined},{...restore,exactStorageBytes:false}]){
  const result=reviewPrivateEvidence({...base,checks:[{...record,restore:invalid}]});
  assert.ok(!result.accepted.includes(id));
  assert.equal(result.pending.find(row=>row.id===id).reason,'matching restore evidence required');
 }
 assert.ok(reviewPrivateEvidence({...base,checks:[{...record,restore}]}).accepted.includes(id));
});

test('matching hashes and bytes do not substitute for reopening every restored file class',()=>{
 const id='matching-database-and-four-bucket-restore';
 const restore={...matchedRestore,fileClasses:fileClasses.map(entry=>
  entry.fileClass==='project-drawing'?{...entry,status:'held'}:entry)};
 const result=reviewPrivateEvidence({...base,checks:[{...pass(id),restore}]});
 assert.deepEqual(result.accepted,[]);
 assert.equal(result.pending.find(row=>row.id===id).reason,'matching restore evidence required');
 assert.deepEqual(reviewPrivateEvidence({...base,checks:[pass(id)]}).accepted,[id]);
});

test('private load PASS requires the documented baseline and distinct complete HTTPS samples',()=>{
 const id='approved-private-https-load';
 const record=pass(id);
 const sessions=httpsBaseline.sessions;
 for(const invalid of [undefined,{...httpsBaseline,approvedPrivateOrigin:false},{...httpsBaseline,transport:'http'},
   {...httpsBaseline,auth:'mock'},{...httpsBaseline,storage:'mock'},{...httpsBaseline,sessionsEvidenceRef:''},
   {...httpsBaseline,sessions:sessions.slice(1)},{...httpsBaseline,sessions:[...sessions.slice(1),sessions[1]]},
   {...httpsBaseline,sessions:[...sessions.slice(1),{...sessions[0],completed:false}]},
   {...httpsBaseline,sessions:[...sessions.slice(1),{...sessions[0],durationMs:null}]}]){
  const result=reviewPrivateEvidence({...base,checks:[{...record,httpsLoad:invalid}]});
  assert.ok(!result.accepted.includes(id));
  assert.equal(result.pending.find(row=>row.id===id).reason,'approved managed HTTPS load baseline evidence required');
 }
 assert.deepEqual(reviewPrivateEvidence({...base,checks:[record]}).accepted,[id]);
 assert.equal(reviewPrivateEvidence({...base,checks:[record]}).productionApproved,false);
});

test('private role smoke requires independent matching canonical HTTPS app origin',()=>{
 const record=pass(smokeId);
 const review=(appOrigin,expectedOrigin)=>reviewPrivateEvidence(
  {...base,checks:[{...record,appOrigin}]},{expectedAppOrigin:expectedOrigin});
 for(const [observed,expected] of [
  [undefined,expectedAppOrigin],
  ['https://another-private-app.example',expectedAppOrigin],
  [expectedAppOrigin,undefined],
  [expectedAppOrigin+'/app.html',expectedAppOrigin],
  ['http://private-app.example','http://private-app.example'],
  [expectedAppOrigin+'/app.html',expectedAppOrigin+'/app.html'],
 ]){
  const result=review(observed,expected);
  assert.ok(!result.accepted.includes(smokeId));
  assert.deepEqual(result.pending[0],{id:smokeId,reason:'matching approved private app origin required'});
  assert.equal(result.productionApproved,false);
  assert.equal(Object.hasOwn(result,'appOrigin'),false);
 }
 const valid=review(expectedAppOrigin,expectedAppOrigin);
 assert.deepEqual(valid.accepted,[smokeId]);
 assert.equal(valid.productionApproved,false);
 assert.equal(Object.hasOwn(valid,'appOrigin'),false);
});
