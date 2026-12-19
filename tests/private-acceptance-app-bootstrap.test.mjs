import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { preflightPrivateAcceptance } from '../scripts/private-acceptance-preflight.mjs';
import { gateRoots, planStagingGates } from '../scripts/staging-gate-plan.mjs';

test('pinned app cannot be verified when its direct bootstrap modules are missing from the manifest',async()=>{
  const preview='https://preview-fixture.example.invalid';
  const authOrigin='https://abcdefghijklmnopqrst.supabase.co';
  const publishableKey='sb_publishable_synthetic_artifact_pin';
  const gitSha='0'.repeat(40);
  const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
  const files={
    'app.html':`<!doctype html><form id="login"></form>
    <script type="module" src="./modules/pwa.js"></script>
    <script type="module">
    import { createClient } from "./modules/vendor-supabase.js";
    const scope = ${JSON.stringify(authOrigin)}, key = ${JSON.stringify(publishableKey)};
    </script>`,
    'sbuild-config.json':'{"supabase_project":"abcdefghijklmnopqrst"}',
    'service-worker.js':'/* fake worker */',
    'manifest.webmanifest':'{}',
  };
  const requests=[];
  const stagingPlan=JSON.parse(await readFile(new URL('../supabase/staging-plan.json',import.meta.url)));
  const observations=Object.fromEntries(planStagingGates(stagingPlan,Object.keys(gateRoots),{}).checklist
    .map(({file})=>[file,'verified']));
  const fixtures=['owner','worker','client'].map((role,i)=>({
    role,userId:'00000000-0000-4000-8000-00000000200'+i,email:role+'@example.invalid',
    password:'synthetic-local-input-only',localizedRoleLabel:role,
  }));
  async function verify(content,artifactOnly=true){
    const manifestBytes=Buffer.from(JSON.stringify({version:1,sourceSha:gitSha,files:
     Object.entries(content).map(([path,bytes])=>({path,bytes:Buffer.byteLength(bytes),sha256:sha256(bytes)}))}));
    return preflightPrivateAcceptance({preview:preview+'/app.html',authOrigin,publishableKey,gitSha,syntheticOnly:true,
      expectedManifestSha256:sha256(manifestBytes),expectedAppSha256:sha256(content['app.html']),
      ...(artifactOnly?{}:{fixtures,schemaEvidence:{gitSha,authOrigin,observedAt:'2026-12-16T00:00:00Z',observations}}),
    },{
      manifestBytes,artifactOnly,stagingPlan,runSyntheticRoles:!artifactOnly,
      browser:{newContext(){assert.fail('Incomplete bootstrap must not start a browser or role sign-in');}},
      async request(url,options){
        assert.equal(url.origin,preview);
        assert.equal(options.method,'GET');
        assert.equal(options.redirect,'error');
        const file=url.pathname.slice(1);
        requests.push(file);
        const body=file==='sbuild-build-manifest.json'?manifestBytes:content[file];
        assert.notEqual(body,undefined);
        return new Response(body,{headers:{'content-type':file.endsWith('.html')?'text/html':file.endsWith('.js')?'text/javascript':'application/json'}});
      }
    });
  }
  const missing=await verify(files);
  assert.equal(missing.code,'APP_BOOTSTRAP_NOT_PINNED');
  assert.equal(missing.ready,false);
  assert.equal(missing.acceptanceGranted,false);
  assert.deepEqual(missing.missingFiles,['modules/pwa.js','modules/vendor-supabase.js']);
  assert.deepEqual(requests,['sbuild-build-manifest.json','app.html']);
  requests.length=0;
  const blockedFull=await verify(files,false);
  assert.equal(blockedFull.code,'APP_BOOTSTRAP_NOT_PINNED');
  assert.deepEqual(requests,['sbuild-build-manifest.json','app.html']);
  requests.length=0;
  const complete=await verify({...files,'modules/pwa.js':'/* mock PWA */','modules/vendor-supabase.js':'/* mock SDK */'});
  assert.equal(complete.code,'PINNED_ARTIFACT_VERIFIED');
  assert.equal(complete.ready,false);
  assert.equal(complete.verifiedFiles,6);
  assert.ok(requests.includes('modules/vendor-supabase.js'));
});

test('the bytes of a boot module are not enough if the HTTPS response will not execute as JavaScript',async()=>{
  const preview='https://preview-fixture.example.invalid';
  const authOrigin='https://abcdefghijklmnopqrst.supabase.co';
  const publishableKey='sb_publishable_synthetic_artifact_pin';
  const gitSha='1'.repeat(40);
  const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
  const files={
    'modules/vendor-supabase.js':'export const createClient=()=>{};',
    'sbuild-config.json':'{"supabase_project":"abcdefghijklmnopqrst"}',
    'app.html':`<!doctype html><form id="login"></form><script type="module">
    import { createClient } from "./modules/vendor-supabase.js";
    const scope = ${JSON.stringify(authOrigin)}, key = ${JSON.stringify(publishableKey)};
    </script>`,
    'service-worker.js':'/* fake worker */',
    'manifest.webmanifest':'{}',
  };
  const manifestBytes=Buffer.from(JSON.stringify({version:1,sourceSha:gitSha,files:
    Object.entries(files).map(([path,bytes])=>({path,bytes:Buffer.byteLength(bytes),sha256:hash(bytes)}))}));
  const input={preview:preview+'/app.html',authOrigin,publishableKey,gitSha,syntheticOnly:true,
    expectedAppSha256:hash(files['app.html']),expectedManifestSha256:hash(manifestBytes)};
  const reads=[];
  let type='text/html; charset=utf-8';
  const options={manifestBytes,artifactOnly:true,async request(url,opts){
    assert.equal(url.origin,preview);
    assert.equal(opts.method,'GET');
    assert.equal(opts.redirect,'error');
    const path=url.pathname.slice(1);
    reads.push(path);
    const body=path==='sbuild-build-manifest.json'?manifestBytes:files[path];
    assert.notEqual(body,undefined);
    return new Response(body,{headers:{'content-type':path.endsWith('vendor-supabase.js')?type:path.endsWith('.js')?'text/javascript':'text/html'}});
  }};
  const wrong=await preflightPrivateAcceptance(input,options);
  assert.equal(wrong.code,'APP_BOOTSTRAP_UNUSABLE_MIME');
  assert.deepEqual(wrong.invalidMimeFiles,['modules/vendor-supabase.js']);
  assert.equal(wrong.ready,false);
  assert.equal(wrong.acceptanceGranted,false);
  assert.equal(reads.filter(path=>path==='modules/vendor-supabase.js').length,1);
  type='text/javascript; charset=utf-8';
  const corrected=await preflightPrivateAcceptance(input,options);
  assert.equal(corrected.code,'PINNED_ARTIFACT_VERIFIED');
  assert.equal(corrected.verifiedFiles,5);
  assert.equal(corrected.ready,false);
});
