import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

// These are whole-app release gates, not replacements for the 383-position register.
export const requiredPrivateChecks = Object.freeze([
 'synthetic-role-login-and-revocation',
 'isolated-auth-confirmation',
 'worker-report-approvals-and-private-evidence',
 'warehouse-estimate-hold-and-receipt',
 'estimate-version-reopen-and-approval',
 'one-client-publication-across-periods',
 'approved-telegram-delivery',
 'matching-database-and-four-bucket-restore',
 'approved-private-https-load',
 'owner-device-acceptance',
]);
const allowed = new Set(requiredPrivateChecks);
const gitHash=/^[a-f0-9]{40}$/;
const artifactHash=/^[a-f0-9]{64}$/;
const statuses = new Set(['pass','fail','blocked','not-run']);
const scopes = new Set(['private-staging','isolated','mock','device']);
const roleSmokeGate='synthetic-role-login-and-revocation';
function canonicalHttpsOrigin(value){
 if(typeof value!=='string')return null;
 try{
  const parsed=new URL(value);
  return parsed.protocol==='https:' && parsed.origin===value ? value : null;
 }catch{return null;}
}
const ownerDeviceGate='owner-device-acceptance';
const privateHttpsLoadGate='approved-private-https-load';
const evidenceReference=value=>typeof value==='string'&&/^[A-Za-z0-9/_:.-]{8,160}$/.test(value);

// Check the operator's restricted #360 baseline record. Not a load runner or #361 evidence.
function privateHttpsBaseline(record){
 const load=record.httpsLoad;
 if(!load || load.approvedPrivateOrigin!==true || load.transport!=='https' ||
  load.auth!=='managed' || load.storage!=='managed' || !evidenceReference(load.sessionsEvidenceRef) ||
  !Array.isArray(load.sessions) || load.sessions.length<20) return false;
 const seen=new Set();
 for(const session of load.sessions){
  if(!session || typeof session.sampleId!=='string' || !/^[A-Za-z0-9_-]{8,80}$/.test(session.sampleId) ||
   seen.has(session.sampleId) || session.completed!==true ||
   !Number.isFinite(session.durationMs) || session.durationMs<=0) return false;
  seen.add(session.sampleId);
 }
 return true;
}

function physicalOwnerEvidence(record){
 const evidence=record.ownerDevice;
 return record.scope==='device' && evidence?.deviceKind==='physical' &&
  evidence.ownerDecision==='accepted' && evidenceReference(evidence.deviceEvidenceRef) &&
  evidenceReference(evidence.ownerDecisionRef) && evidence.deviceEvidenceRef!==evidence.ownerDecisionRef;
}

const restoreGate='matching-database-and-four-bucket-restore';
const restoredClasses=new Set(['work-photo','question-attachment','purchase-receipt','project-drawing']);

function reopenedFileClasses(entries){
 if(!Array.isArray(entries)||entries.length!==restoredClasses.size)return false;
 const missing=new Set(restoredClasses);
 return entries.every(entry=>entry?.status==='reopened'&&evidenceReference(entry.evidenceRef)&&missing.delete(entry.fileClass));
}

// Compare attestations, not object data. The operator retains the separately
// produced DB restore log and Storage verification report in the private record.
function matchingRestoreEvidence(restore) {
 return !!restore && [restore.databaseCheckpointSha256,restore.storageCheckpointSha256,
  restore.databaseDumpSha256,restore.storageManifestSha256].every(value=>typeof value==='string'&&artifactHash.test(value)) &&
  restore.databaseCheckpointSha256===restore.storageCheckpointSha256 &&
  restore.matchedPrivateBuckets===4 && restore.exactStorageBytes===true && reopenedFileClasses(restore.fileClasses);
}

export function reviewPrivateEvidence(candidate,{expectedAppOrigin}={}) {
 if(!candidate||candidate.version!==1||!gitHash.test(candidate.gitSha??'')||
    !artifactHash.test(candidate.artifactSha256??'')||candidate.syntheticOnly!==true||
    candidate.targetKind!=='private-staging'||!Array.isArray(candidate.checks)){
  throw Error('Supply a pinned private staging artifact and synthetic-only evidence.');
 }
 const byId=new Map();
 for(const record of candidate.checks){
  if(!record||!allowed.has(record.id)||byId.has(record.id)||!statuses.has(record.status)||!scopes.has(record.scope))
    throw Error('Duplicate or unsupported acceptance record.');
  if(record.status==='pass' &&
    (record.artifactSha256!==candidate.artifactSha256||record.gitSha!==candidate.gitSha||
      !evidenceReference(record.evidenceRef)||
      typeof record.verifiedAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(record.verifiedAt)||
      (!Number.isFinite(Date.parse(record.verifiedAt))||
       new Date(record.verifiedAt).toISOString()!==record.verifiedAt.replace(/Z$/,'.000Z')))) {
    throw Error('A passed result must link to the exact candidate and a dated record.');
  }
  byId.set(record.id,record);
 }
 const approvedAppOrigin=canonicalHttpsOrigin(expectedAppOrigin);
 const pending=[], accepted=[];
 for(const id of requiredPrivateChecks){
  const record=byId.get(id);
  if(!record||record.status!=='pass'){pending.push({id,reason:record?.status||'missing'});continue;}
  if(id===ownerDeviceGate && !physicalOwnerEvidence(record)){
    pending.push({id,reason:'physical device and owner decision evidence required'});continue;
  }
  if(record.scope!=='private-staging' && id!==ownerDeviceGate){
    pending.push({id,reason:'not private staging evidence'});continue;
  }
  if(id===roleSmokeGate && (!approvedAppOrigin || record.appOrigin!==approvedAppOrigin)){
   pending.push({id,reason:'matching approved private app origin required'});continue;
  }
  if(id===restoreGate && !matchingRestoreEvidence(record.restore)){
    pending.push({id,reason:'matching restore evidence required'});continue;
  }
  if(id===privateHttpsLoadGate && !privateHttpsBaseline(record)){
    pending.push({id,reason:'approved managed HTTPS load baseline evidence required'});continue;
  }
  accepted.push(id);
 }
 return {gitSha:candidate.gitSha,artifactSha256:candidate.artifactSha256,
  accepted,pending,allPrivateGatesRecorded:!pending.length,productionApproved:false};
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 try{
  const file=process.argv[2];
  if(!file)throw Error('Usage: node scripts/review-private-release-evidence.mjs <local metadata.json>');
  const result=reviewPrivateEvidence(JSON.parse(await readFile(file,'utf8')),
   {expectedAppOrigin:process.env.SBUILD_EXPECTED_PRIVATE_APP_ORIGIN});
  console.log(JSON.stringify(result,null,2));
  if(!result.allPrivateGatesRecorded)process.exitCode=2;
 }catch(error){
  console.error(error.message);process.exitCode=1;
 }
}
