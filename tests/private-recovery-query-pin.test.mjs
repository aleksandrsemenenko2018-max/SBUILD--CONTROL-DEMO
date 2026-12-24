import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import {preflightPrivateAcceptance} from '../scripts/private-acceptance-preflight.mjs';

test('private recovery requires the exact versioned script as usable HTTPS JavaScript before Auth',async()=>{
 const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
 const gitSha='a'.repeat(40), preview='https://fixture-only.example.invalid';
 const authOrigin='https://abcdefghijklmnopqrst.supabase.co', publishableKey='sb_publishable_local_fixture_recovery';
 const recovery='modules/password-recovery.js';
 const files={
  'app.html':'<!doctype html><!-- '+authOrigin+' '+publishableKey+' -->',
  'password-reset.html':"<!doctype html><script type='module'>\nimport { mountPasswordRecovery } from './modules/password-recovery.js?v=2';\n</script>",
  'sbuild-config.json':'{}','manifest.webmanifest':'{}','service-worker.js':'/* fixture */',
  [recovery]:'export const stable = 1;',
 };
 const manifestBytes=Buffer.from(JSON.stringify({version:1,sourceSha:gitSha,files:Object.entries(files).map(([path,bytes])=>({
  path,bytes:Buffer.byteLength(bytes),sha256:sha(bytes),
 }))}));
 const input={preview:preview+'/app.html',authOrigin,syntheticOnly:true,gitSha,publishableKey,
  expectedManifestSha256:sha(manifestBytes),expectedAppSha256:sha(files['app.html'])};
 const calls=[];
 const probe=(mode)=>preflightPrivateAcceptance(input,{manifestBytes,artifactOnly:true,
  browser:{newContext(){assert.fail('no Auth browser expected');}},
  async request(url,{method,redirect}){
   assert.equal(url.origin,preview);
   assert.equal(method,'GET');
   assert.equal(redirect,'error');
   const path=url.pathname.slice(1)+url.search;
   calls.push(path);
   if(path==='sbuild-build-manifest.json')return new Response(manifestBytes);
   if(path===recovery+'?v=2'){
    if(mode==='redirect')return new Response(null,{status:302,headers:{location:'/modules/password-recovery.js'}});
    return new Response(mode==='bytes'?'export const stable = 2;':files[recovery],{
     status:mode==='partial'?206:200,headers:{'content-type':mode==='mime'?'text/plain':'text/javascript; charset=utf-8'},
    });
   }
   assert.ok(Object.hasOwn(files,path));
   return new Response(files[path],{headers:{'content-type':path.endsWith('.js')&&!(mode==='bare-mime'&&path===recovery)?'text/javascript':path.endsWith('.html')?'text/html':'text/plain'}});
  },
 });
 for(const mode of ['bytes','mime','redirect','partial','bare-mime']){
  const result=await probe(mode);
  assert.equal(result.artifactVerified,undefined,mode);
  assert.equal(result.ready,false,mode);
 }
 const result=await probe('valid');
 assert.equal(result.artifactVerified,true);
 assert.equal(result.ready,false);
 assert.equal(result.acceptanceGranted,false);
 assert.ok(calls.includes(recovery+'?v=2'));
 assert.ok(calls.every(path=>!path.includes('auth/')));
});

test('artifact-only report distinguishes an omitted recovery pair, a missing module and a verified pair',async()=>{
 const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
 const gitSha='1'.repeat(40), preview='https://fixture-only.example.invalid';
 const authOrigin='https://abcdefghijklmnopqrst.supabase.co';
 const publishableKey='sb_publishable_local_fixture_recovery', module='modules/password-recovery.js';
 const page="<!doctype html><script type='module'>\nimport { mountPasswordRecovery } from './modules/password-recovery.js?v=2';\n</script>";
 for(const [extras,state,ok] of [
  [{},'not-in-artifact',true],
  [{[module]:'export const stable=1;'},'not-verified',true],
  [{'password-reset.html':page},'not-verified',false],
  [{'password-reset.html':page,[module]:'export const stable=1;'},'pinned-pair-verified',true],
 ]){
  const files={
   'app.html':'<!doctype html><!-- '+authOrigin+' '+publishableKey+' -->',
   'sbuild-config.json':'{}','manifest.webmanifest':'{}','service-worker.js':'/* fixture */',...extras,
  };
  const manifestBytes=Buffer.from(JSON.stringify({version:1,sourceSha:gitSha,files:Object.entries(files).map(([path,body])=>({
   path,bytes:Buffer.byteLength(body),sha256:hash(body),
  }))}));
  const input={preview:preview+'/app.html',authOrigin,syntheticOnly:true,gitSha,publishableKey,
   expectedManifestSha256:hash(manifestBytes),expectedAppSha256:hash(files['app.html'])};
  const calls=[];
  const result=await preflightPrivateAcceptance(input,{manifestBytes,artifactOnly:true,async request(url){
   assert.equal(url.origin,preview);
   const path=url.pathname.slice(1);
   calls.push(path+url.search);
   if(path==='sbuild-build-manifest.json')return new Response(manifestBytes);
   assert.ok(Object.hasOwn(files,path));
   return new Response(files[path],{headers:{'content-type':path.endsWith('.js')?'text/javascript':path.endsWith('.html')?'text/html':'text/plain'}});
  }});
  assert.equal(result.code,ok?'PINNED_ARTIFACT_VERIFIED':'RECOVERY_IMPORT_NOT_PINNED');
  assert.equal(result.recoveryArtifact,state);
  assert.equal(result.artifactVerified===true,ok);
  assert.equal(result.ready,false);
  assert.equal(result.acceptanceGranted,false);
  assert.equal(calls.includes(module+'?v=2'),state==='pinned-pair-verified');
 }
});
