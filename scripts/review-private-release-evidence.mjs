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
const directions = new Set(['owner-device-acceptance']);

export function reviewPrivateEvidence(candidate) {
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
      typeof record.evidenceRef!=='string'||!/^[A-Za-z0-9/_:.-]{8,160}$/.test(record.evidenceRef)||
      typeof record.verifiedAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(record.verifiedAt)||
      (!Number.isFinite(Date.parse(record.verifiedAt))||
       new Date(record.verifiedAt).toISOString()!==record.verifiedAt.replace(/Z$/,'.000Z')))) {
    throw Error('A passed result must link to the exact candidate and a dated record.');
  }
  byId.set(record.id,record);
 }
 const pending=[], accepted=[];
 for(const id of requiredPrivateChecks){
  const record=byId.get(id);
  if(!record||record.status!=='pass'){pending.push({id,reason:record?.status||'missing'});continue;}
  if(record.scope!=='private-staging' && !(record.scope==='device'&&directions.has(id))){
    pending.push({id,reason:'not private staging evidence'});continue;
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
  const result=reviewPrivateEvidence(JSON.parse(await readFile(file,'utf8')));
  console.log(JSON.stringify(result,null,2));
  if(!result.allPrivateGatesRecorded)process.exitCode=2;
 }catch(error){
  console.error(error.message);process.exitCode=1;
 }
}
