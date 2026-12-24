#!/usr/bin/env node
// Read-only preflight. Synthetic role sign-in is separately opt-in and never
// constitutes staging acceptance or permission to send notifications/deploy.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { checkStagingAvailability } from './check-staging-availability.mjs';
import { hasPrivilegedClientCredential } from './build-staging-preview.mjs';
import { runRoleSmoke, validateSmokeConfig, validateSmokePins } from './private-role-smoke.mjs';
import { planStagingGates } from './staging-gate-plan.mjs';

const sha40=/^[a-f0-9]{40}$/u, sha64=/^[a-f0-9]{64}$/u;
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const maxFile=10*1024*1024, maxTotal=30*1024*1024, maxManifest=512*1024;
const eligiblePath=/^(?:app[.]html|index[.]html|director[.]html|premium-dashboard[.]html|portfolio[.]html|password-reset[.]html|manifest[.]webmanifest|service-worker[.]js|sbuild-config[.]json|modules\/[\w][\w.-]*[.]js|icons\/sbuild-(?:192|512)[.]png)$/u;
const stageHost=/^([a-z0-9]{20})[.]supabase[.]co$/u;
const recoveryPage='password-reset.html';
const recoveryModule='modules/password-recovery.js';
const recoveryImport="import { mountPasswordRecovery } from './modules/password-recovery.js?v=2';";
const javascriptMime=/^(?:text|application)\/(?:java|ecma)script$/u;
const contentType=headers=>(headers.get('content-type')??'').split(';',1)[0].trim().toLowerCase();
const baselineFiles=['app.html','sbuild-config.json','service-worker.js','manifest.webmanifest'];
const mainGates=['signIn','workReport','customerReport','procurement','estimateReview'];
const blocked=code=>({ready:false,code,roles:[],acceptanceGranted:false,externalMessaging:false,productionApproved:false});
const recoveryBlocked=code=>({...blocked(code),recoveryArtifact:'not-verified'});
const checkoutConfig=JSON.parse(await readFile(new URL('../sbuild-config.json',import.meta.url),'utf8'));
const productionRef=checkoutConfig.supabase_project;

function verifyManifest(bytes, gitSha, expectedHash) {
  if (!Buffer.isBuffer(bytes) || bytes.length>maxManifest || digest(bytes)!==expectedHash) throw Error('manifest-pin');
  const data=JSON.parse(bytes.toString('utf8'));
  if (data?.version!==1 || data.sourceSha!==gitSha || !Array.isArray(data.files) ||
      !data.files.length || data.files.length>512) throw Error('manifest-shape');
  const seen=new Set();let total=0;
  for(const file of data.files){
    if(!file||!eligiblePath.test(file.path)||seen.has(file.path)||!Number.isSafeInteger(file.bytes)||
       file.bytes<1||file.bytes>maxFile||!sha64.test(file.sha256))throw Error('manifest-file');
    seen.add(file.path);total+=file.bytes;
  }
  if(total>maxTotal||!baselineFiles.every(path=>seen.has(path)))throw Error('manifest-scope');
  return data.files;
}

// Check direct local script references actually used by the pinned app entry.
// This is deliberately not a transitive JS dependency scanner.
function appBootstrapModules(html) {
  const referenced=new Set();
  for(const [,attributes,body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/giu)){
    const source=/(?:^|\s)src\s*=\s*(['"])(?:\.?\/)?(modules\/[\w][\w.-]*[.]js)\1/iu.exec(attributes);
    if(source)referenced.add(source[2]);
    if(!/(?:^|\s)type\s*=\s*(['"])module\1(?:\s|$)/iu.test(attributes))continue;
    for(const match of body.matchAll(/^[\t ]*import[\t ]+(?:[^;\r\n]*?\bfrom[\t ]*)?(['"])(?:\.?\/)?(modules\/[\w][\w.-]*[.]js)\1(?=[\t ]*(?:;|$))/gmu))
      referenced.add(match[2]);
  }
  return [...referenced].sort();
}

async function getPinned(request,url,file) {
  const response=await request(url,{method:'GET',redirect:'error',signal:AbortSignal.timeout(8000)});
  if (response?.status!==200 || response.redirected || (response.url && response.url!==url.href)) {
    const error=Error('response');
    if (response?.status>=300 && response.status<400) error.httpFailure='redirect';
    else if (response?.status===404) error.httpFailure='not-found';
    throw error;
  }
  const advertised=response.headers.get('content-length');
  const compressed=response.headers.get('content-encoding');
  if (advertised && !compressed && Number(advertised)!==file.bytes) throw Error('size');
  const reader=response.body?.getReader();
  if(!reader)throw Error('body');
  const chunks=[];let total=0;
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      total+=value.length;
      if(total>file.bytes)throw Error('size');
      chunks.push(value);
    }
  }finally{await reader.cancel().catch(()=>{});}
  const bytes=Buffer.concat(chunks);
  if(total!==file.bytes||digest(bytes)!==file.sha256)throw Error('bytes');
  return {bytes,headers:response.headers};
}

export async function preflightPrivateAcceptance(raw, {
  manifestBytes, stagingPlan, request=fetch, browser, storageState, runSyntheticRoles=false, artifactOnly=false,
}={}) {
  let cfg,files,auth,preview,plan;
  try{
    if(!raw||raw.syntheticOnly!==true||!sha40.test(raw.gitSha)||!sha64.test(raw.expectedManifestSha256)||
       !/^sb_publishable_[A-Za-z0-9_-]{16,}$/u.test(raw.publishableKey??''))throw Error('input');
    if(artifactOnly&&(runSyntheticRoles||Object.hasOwn(raw,'fixtures')))throw Error('artifact-scope');
    cfg=artifactOnly?validateSmokePins(raw):validateSmokeConfig(raw);
    preview=new URL(cfg.preview);auth=new URL(cfg.authOrigin);
    const ref=stageHost.exec(auth.hostname)?.[1];
    if(!ref||ref===productionRef||preview.origin==='https://'+productionRef+'.supabase.co')throw Error('stage');
    files=verifyManifest(manifestBytes,raw.gitSha,raw.expectedManifestSha256);
    if(files.find(file=>file.path==='app.html').sha256!==cfg.expectedAppSha256)throw Error('app-pin');
    if(!artifactOnly){
      const evidence=raw.schemaEvidence;
      if(!evidence||evidence.gitSha!==raw.gitSha||evidence.authOrigin!==auth.origin||
         typeof evidence.observedAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/u.test(evidence.observedAt)||
         !Number.isFinite(Date.parse(evidence.observedAt))||
         new Date(evidence.observedAt).toISOString()!==evidence.observedAt.replace(/Z$/,'.000Z'))
        return blocked('SCHEMA_EVIDENCE_NOT_BOUND');
      plan=planStagingGates(stagingPlan,mainGates,evidence.observations);
    }
  }catch{return blocked('INVALID_PINS_OR_INPUT');}
  if(!artifactOnly&&(plan.conflicts.length||plan.unresolved.length||plan.checklist.some(row=>row.state!=='verified')))
    return blocked('SCHEMA_NOT_VERIFIED');

  const recorded=new Map(), declaredFiles=new Set(files.map(file=>file.path)), scriptTypes=new Map();
  let bootstrapModules=[], recoveryRequested=false;
  let pinnedPath='sbuild-build-manifest.json';
  try{
    const manifestUrl=new URL('sbuild-build-manifest.json',preview);
    await getPinned(request,manifestUrl,{bytes:manifestBytes.length,sha256:raw.expectedManifestSha256});
    for(const file of files){
      pinnedPath=file.path;
      const url=new URL(file.path,preview),record=await getPinned(request,url,file);
      const mime=contentType(record.headers);
      if(((file.path==='app.html'||file.path===recoveryPage)&&mime!=='text/html') ||
         (file.path==='service-worker.js'&&!javascriptMime.test(mime))){
        return {...blocked('REQUIRED_ENTRYPOINT_UNUSABLE_MIME'),invalidMimeFiles:[file.path]};
      }
      if(file.path.endsWith('.js')){
        scriptTypes.set(file.path,mime);
      }
      if(!file.path.endsWith('.png')){
        const content=record.bytes.toString('utf8');
        if(content.includes(productionRef)||hasPrivilegedClientCredential(content))throw Error('production');
        const keys=[...content.matchAll(/sb_publishable_[A-Za-z0-9_-]+/gu)];
        if(keys.some(([key])=>key!==raw.publishableKey))throw Error('key');
        if(file.path===recoveryPage){
          // The recovery build has one fixed, versioned import. Do not follow
          // arbitrary query strings present in the HTML or in other modules.
          recoveryRequested=content.split(/\r?\n/u).some(line=>line.trim()===recoveryImport);
          if(!recoveryRequested||!declaredFiles.has(recoveryModule))return recoveryBlocked('RECOVERY_IMPORT_NOT_PINNED');
        }
        if(file.path==='app.html'){
          if(!content.includes(auth.origin)||!content.includes(raw.publishableKey))throw Error('auth-binding');
          bootstrapModules=appBootstrapModules(content);
          const missingFiles=bootstrapModules.filter(path=>!declaredFiles.has(path));
          if(missingFiles.length)return { ...blocked('APP_BOOTSTRAP_NOT_PINNED'),missingFiles };
        }
      }
      if(file.path==='app.html'||file.path==='sbuild-config.json') recorded.set(url.href,record);
    }
  }catch(error){
    if(pinnedPath==='app.html' && error?.httpFailure==='redirect')return blocked('PINNED_APP_REDIRECT');
    if(pinnedPath==='app.html' && error?.httpFailure==='not-found')return blocked('PINNED_APP_NOT_FOUND');
    return blocked('ARTIFACT_NOT_MATCHED');
  }

  const invalidMimeFiles=bootstrapModules.filter(path=>!javascriptMime.test(scriptTypes.get(path)??''));
  if(invalidMimeFiles.length)return { ...blocked('APP_BOOTSTRAP_UNUSABLE_MIME'),invalidMimeFiles };

  if(recoveryRequested){
    const pinned=files.find(file=>file.path===recoveryModule);
    if(!javascriptMime.test(scriptTypes.get(recoveryModule)??''))return recoveryBlocked('RECOVERY_IMPORT_UNUSABLE_MIME');
    const versionedUrl=new URL(recoveryModule+'?v=2',preview);
    try{
      const record=await getPinned(request,versionedUrl,pinned);
      if(!javascriptMime.test(contentType(record.headers)))return recoveryBlocked('RECOVERY_IMPORT_UNUSABLE_MIME');
    }catch{return recoveryBlocked('RECOVERY_IMPORT_NOT_MATCHED');}
  }

  if(artifactOnly)return { ...blocked('PINNED_ARTIFACT_VERIFIED'),
    artifactVerified:true,gitSha:raw.gitSha,verifiedFiles:files.length,
    recoveryArtifact:recoveryRequested?'pinned-pair-verified':
      declaredFiles.has(recoveryModule)?'not-verified':'not-in-artifact' };

  // Reuse the availability checks without a second request for pinned assets.
  const availability=await checkStagingAvailability({
    preview:preview.origin,project:auth.origin,publishableKey:raw.publishableKey,
    request:(url,options)=>{
      const record=recorded.get(url.href);
      return record?new Response(record.bytes,{headers:record.headers}):request(url,options);
    },
  });
  if(availability.some(row=>row.code!=='OK'))return blocked('AVAILABILITY_NOT_VERIFIED');
  if(!runSyntheticRoles||!browser)return blocked('SYNTHETIC_ROLES_NOT_RUN');
  let roles;
  try{roles=await runRoleSmoke(browser,cfg,storageState);}
  catch{return blocked('SYNTHETIC_ROLES_NOT_VERIFIED');}
  const ready=roles.length===cfg.fixtures.length&&roles.every(row=>row.ok);
  return { ...blocked(ready?'PREFLIGHT_READY':'SYNTHETIC_ROLES_NOT_VERIFIED'),
    ready,gitSha:raw.gitSha,verifiedFiles:files.length,roles:roles.map(({role,ok})=>({role,ok})),
  };
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 let browser,context;
 try{
  if(process.env.SBUILD_ENABLE_PRIVATE_PREFLIGHT!=='yes')throw Error();
  const input=JSON.parse(process.env.SBUILD_PRIVATE_PREFLIGHT_CONFIG??'');
  const paths=process.argv.slice(2);
  if(paths.length!==1)throw Error();
  const artifactOnly=process.env.SBUILD_PRIVATE_ARTIFACT_ONLY==='yes';
  const runSyntheticRoles=process.env.SBUILD_ENABLE_PRIVATE_SMOKE==='yes';
  if(artifactOnly&&(runSyntheticRoles||Object.hasOwn(input,'fixtures')))throw Error();
  const [{chromium,request:playwrightRequest},manifestBytes,stagingPlan]=await Promise.all([
   import('playwright'),readFile(paths[0]),
   artifactOnly?undefined:readFile(new URL('../supabase/staging-plan.json',import.meta.url),'utf8').then(JSON.parse),
  ]);
  const classified=artifactOnly?validateSmokePins(input):validateSmokeConfig(input);
  const origin=new URL(classified.preview).origin;
  const storageState=process.env.SBUILD_PREVIEW_STORAGE_STATE||undefined;
  if(storageState)context=await playwrightRequest.newContext({storageState});
  const fetchVerified=async (url,options)=>{
    if(!context||url.origin!==origin)return fetch(url,options);
    const response=await context.get(url.href,{maxRedirects:0,timeout:8000});
    const buffer=await response.body();
    if(buffer.length>maxFile)throw Error();
    return new Response(buffer,{status:response.status(),headers:response.headers()});
  };
  if(runSyntheticRoles)browser=await chromium.launch({headless:true});
  const report=await preflightPrivateAcceptance(input,{manifestBytes,stagingPlan,request:fetchVerified,browser,storageState,runSyntheticRoles,artifactOnly});
  console.log(JSON.stringify(report));
  if(!(artifactOnly?report.artifactVerified:report.ready))process.exitCode=2;
 }catch{
  console.error('Private acceptance preflight did not complete. Check authorized input and exact artifact pins.');
  process.exitCode=2;
 }finally{await context?.dispose();await browser?.close();}
}
