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
        const type = path.endsWith('.html') ? 'text/html' : path.endsWith('.json') ? 'application/json' : 'application/octet-stream';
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
