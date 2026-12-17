import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildStagingPreview } from '../scripts/build-staging-preview.mjs';
import { preflightPrivateAcceptance } from '../scripts/private-acceptance-preflight.mjs';
import { gateRoots, planStagingGates } from '../scripts/staging-gate-plan.mjs';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

test('private preflight verifies the actual built release including its exact password recovery page', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sbuild-release-manifest-'));
  try {
    const stage = 'https://abcdefghijklmnopqrst.supabase.co';
    const preview = 'https://staging-fixture.example.invalid';
    const gitSha = '1234567890abcdef1234567890abcdef12345678';
    const publishableKey = 'sb_publishable_synthetic_build_only';
    const release = await buildStagingPreview(join(root, 'release'), stage, publishableKey, gitSha);
    const manifestName = 'sbuild-build-manifest.json';
    const manifestBytes = await readFile(join(release, manifestName));
    const manifest = JSON.parse(manifestBytes);
    const authorizedPaths = new Set([manifestName, ...manifest.files.map(file => file.path)]);
    const stagingPlan = JSON.parse(await readFile(new URL('../supabase/staging-plan.json', import.meta.url)));
    const observations = Object.fromEntries(planStagingGates(stagingPlan, Object.keys(gateRoots), {})
      .checklist.map(row => [row.file, 'verified']));
    assert.ok(authorizedPaths.has('password-reset.html'), 'The release builder includes the approved recovery page');
    const requests = [];
    const input = {
      preview: preview + '/app.html', authOrigin: stage, syntheticOnly: true,
      gitSha, publishableKey, expectedManifestSha256: sha256(manifestBytes),
      expectedAppSha256: manifest.files.find(file => file.path === 'app.html').sha256,
      fixtures: ['owner', 'worker', 'client'].map((role, i) => ({
        userId: '00000000-0000-4000-8000-00000007900' + i, role,
        email: role + '@example.invalid', password: 'local-fixture-only', localizedRoleLabel: role,
      })),
      schemaEvidence: { gitSha, authOrigin: stage, observedAt: '2026-12-16T00:00:00Z', observations },
    };
    let changeRecovery = false;
    const options = {
      manifestBytes, stagingPlan,
      async request(value, { method = 'GET', redirect } = {}) {
        const url = new URL(value);
        assert.equal(method, 'GET');
        assert.equal(redirect, 'error');
        requests.push(url.pathname);
        if (url.origin === stage && url.pathname === '/auth/v1/health') return Response.json({ version: 'local-stub' });
        const path = url.pathname.slice(1);
        assert.equal(url.origin, preview);
        assert.ok(authorizedPaths.has(path));
        const bytes = await readFile(join(release, path));
        if (changeRecovery && path === 'password-reset.html') bytes[0] ^= 1;
        const type = path.endsWith('.html') ? 'text/html' : path.endsWith('.js') ? 'text/javascript'
          : path.endsWith('.json') ? 'application/json' : 'application/octet-stream';
        return new Response(bytes, { headers: { 'content-type': type } });
      },
    };
    const result = await preflightPrivateAcceptance(input, options);
    assert.equal(result.code, 'SYNTHETIC_ROLES_NOT_RUN');
    assert.equal(result.ready, false);
    assert.equal(result.acceptanceGranted, false);
    assert.equal(requests.filter(path => path === '/password-reset.html').length, 1);
    assert.equal(requests.filter(path => path === '/auth/v1/health').length, 1);
    requests.length = 0;
    changeRecovery = true;
    const drift = await preflightPrivateAcceptance(input, options);
    assert.equal(drift.code, 'ARTIFACT_NOT_MATCHED');
    assert.ok(!requests.includes('/auth/v1/health'), 'A mismatched recovery file stops before the backend probe');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('artifact-only preflight needs no credentials or schema and cannot contact Auth or report role readiness', async () => {
  const preview = 'https://release-fixture.example.invalid';
  const authOrigin = 'https://abcdefghijklmnopqrst.supabase.co';
  const publishableKey = 'sb_publishable_synthetic_artifact_pin';
  const gitSha = '0'.repeat(40);
  const files = {
    'app.html': '<!doctype html><title>Local fixture</title><!-- ' + authOrigin + ' ' + publishableKey + ' -->',
    'sbuild-config.json': '{"supabase_project":"abcdefghijklmnopqrst"}',
    'service-worker.js': '/* local fixture */',
    'manifest.webmanifest': '{}',
  };
  const manifestBytes = Buffer.from(JSON.stringify({ version: 1, sourceSha: gitSha,
    files: Object.entries(files).map(([path, bytes]) => ({ path, bytes: Buffer.byteLength(bytes), sha256: sha256(bytes) })),
  }));
  const raw = {
    preview: preview + '/app.html', authOrigin, publishableKey, gitSha, syntheticOnly: true,
    expectedManifestSha256: sha256(manifestBytes), expectedAppSha256: sha256(files['app.html']),
  };
  const requested = [];
  const options = {
    manifestBytes, artifactOnly: true,
    browser: { newContext() { assert.fail('Artifact-only mode must not create a role browser'); } },
    async request(value, { method, redirect }) {
      const url = new URL(value);
      requested.push([url.origin, url.pathname]);
      assert.equal(url.origin, preview);
      assert.equal(method, 'GET');
      assert.equal(redirect, 'error');
      const path = url.pathname.slice(1);
      const body = path === 'sbuild-build-manifest.json' ? manifestBytes : files[path];
      assert.notEqual(body, undefined);
      return new Response(body,{headers:{'content-type':
        path.endsWith('.html')?'text/html':path.endsWith('.js')?'text/javascript':'application/json'}});
    },
  };
  const result = await preflightPrivateAcceptance(raw, options);
  assert.equal(result.code, 'PINNED_ARTIFACT_VERIFIED');
  assert.equal(result.artifactVerified, true);
  assert.equal(result.verifiedFiles, 4);
  assert.equal(result.ready, false);
  assert.equal(result.acceptanceGranted, false);
  assert.equal(result.productionApproved, false);
  assert.equal(requested.length, 5);
  const full = await preflightPrivateAcceptance(raw, { ...options, artifactOnly: false });
  assert.equal(full.code, 'INVALID_PINS_OR_INPUT');
  const mixed = await preflightPrivateAcceptance(raw, { ...options, runSyntheticRoles: true });
  assert.equal(mixed.code, 'INVALID_PINS_OR_INPUT');
  assert.equal(requested.length, 5, 'Rejected scope never starts another request');
});

test('pinned manifest and application assets require a complete HTTP 200 response', async () => {
  const preview = 'https://release-status-fixture.example.invalid';
  const authOrigin = 'https://abcdefghijklmnopqrst.supabase.co';
  const publishableKey = 'sb_publishable_synthetic_status_only';
  const gitSha = 'a'.repeat(40);
  const files = {
    'app.html': '<!doctype html><script type="module">\nimport "./modules/main.js";\n</script><!-- '+authOrigin+' '+publishableKey+' -->',
    'modules/main.js': '/* isolated bootstrap fixture */',
    'sbuild-config.json': '{"supabase_project":"abcdefghijklmnopqrst"}',
    'service-worker.js': '/* isolated worker fixture */',
    'manifest.webmanifest': '{}',
  };
  const manifestBytes = Buffer.from(JSON.stringify({version:1,sourceSha:gitSha,
    files:Object.entries(files).map(([path,text])=>({path,bytes:Buffer.byteLength(text),sha256:sha256(text)})),
  }));
  const raw = {preview:preview+'/app.html',authOrigin,publishableKey,gitSha,syntheticOnly:true,
    expectedManifestSha256:sha256(manifestBytes),expectedAppSha256:sha256(files['app.html'])};
  for (const partial of ['sbuild-build-manifest.json','app.html','modules/main.js']) {
    const seen = [];
    const result = await preflightPrivateAcceptance(raw,{manifestBytes,artifactOnly:true,request:async (url,options)=>{
      assert.equal(url.origin,preview);
      assert.equal(options.redirect,'error');
      const path = url.pathname.slice(1);
      seen.push(path);
      const bytes = path==='sbuild-build-manifest.json' ? manifestBytes : files[path];
      assert.notEqual(bytes,undefined);
      return new Response(bytes,{status:path===partial ? 206 : 200,
        headers:{'content-type':path.endsWith('.html')?'text/html':path.endsWith('.js')?'text/javascript':'text/plain'}});
    }});
    assert.equal(result.code,'ARTIFACT_NOT_MATCHED',partial+' must stop even with matching bytes');
    assert.equal(result.ready,false);
    assert.equal(result.artifactVerified,undefined);
    assert.equal(seen.at(-1),partial,'no further requests after a partial required response');
  }
});

test('byte-exact password recovery and service worker also require usable MIME', async () => {
  const preview='https://mime-fixture.example.invalid';
  const authOrigin='https://abcdefghijklmnopqrst.supabase.co';
  const publishableKey='sb_publishable_synthetic_entrypoint_mime';
  const gitSha='a'.repeat(40);
  const files={
    'app.html':'<!doctype html><form id="login"></form><!-- '+authOrigin+' '+publishableKey+' -->',
    'sbuild-config.json':'{"supabase_project":"abcdefghijklmnopqrst"}',
    'manifest.webmanifest':'{}',
    'password-reset.html':`<!doctype html><script type="module">
    import { mountPasswordRecovery } from './modules/password-recovery.js?v=2';
    </script>`,
    'modules/password-recovery.js':'export const mountPasswordRecovery = () => {};',
    'service-worker.js':'/* pinned but not necessarily served as JavaScript */',
  };
  const manifestBytes=Buffer.from(JSON.stringify({version:1,sourceSha:gitSha,files:
    Object.entries(files).map(([path,body])=>({path,bytes:Buffer.byteLength(body),sha256:sha256(body)}))}));
  const config={preview:preview+'/app.html',authOrigin,publishableKey,gitSha,syntheticOnly:true,
    expectedAppSha256:sha256(files['app.html']),expectedManifestSha256:sha256(manifestBytes)};
  const seen=[];
  let wrongPath;
  const options={manifestBytes,artifactOnly:true,async request(url,params){
    assert.equal(url.origin,preview);
    assert.equal(params.redirect,'error');
    const path=url.pathname.slice(1);
    const body=path==='sbuild-build-manifest.json'?manifestBytes:files[path];
    assert.notEqual(body,undefined);
    seen.push(path+url.search);
    const mime=path===wrongPath?'application/octet-stream':path.endsWith('.html')?'text/html; charset=utf-8':
      path==='service-worker.js'?'application/javascript; charset=utf-8':path.endsWith('.js')?'text/javascript; charset=utf-8':'application/json';
    return new Response(body,{status:200,headers:{'content-type':mime}});
  }};
  const good=await preflightPrivateAcceptance(config,options);
  assert.equal(good.artifactVerified,true);
  assert.equal(good.verifiedFiles,Object.keys(files).length);
  assert.equal(good.ready,false);
  assert.ok(seen.includes('modules/password-recovery.js?v=2'));
  for (const candidate of ['password-reset.html','service-worker.js']) {
    wrongPath=candidate;
    const failures=await preflightPrivateAcceptance(config,options);
    assert.equal(failures.code,'REQUIRED_ENTRYPOINT_UNUSABLE_MIME');
    assert.deepEqual(failures.invalidMimeFiles,[candidate]);
    assert.equal(failures.artifactVerified,undefined);
    assert.equal(failures.ready,false);
  }
});
