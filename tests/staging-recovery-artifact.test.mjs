import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildStagingPreview } from '../scripts/build-staging-preview.mjs';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

test('private artifact ships the proven password reset callback and pins its exact bytes', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sbuild-recovery-build-'));
  const output = join(dir, 'preview');
  const backend = 'https://abcdefghijklmnopqrst.supabase.co';
  const key = 'sb_publishable_recovery_fixture_123456';
  try {
    await buildStagingPreview(output, backend, key);
    const manifest = JSON.parse(await readFile(join(output, 'sbuild-build-manifest.json'), 'utf8'));
    for (const path of ['password-reset.html', 'modules/password-recovery.js', 'modules/vendor-supabase.js', 'modules/app-language.js']) {
      const bytes = await readFile(join(output, path));
      assert.deepEqual(manifest.files.find(row => row.path === path), { path, bytes: bytes.length, sha256: sha256(bytes) });
    }
    const page = await readFile(join(output, 'password-reset.html'), 'utf8');
    assert.ok(page.includes("createClient('" + backend + "', '" + key + "'"));
    assert.ok(page.includes("from './modules/vendor-supabase.js'"));
    assert.ok(page.includes("from './modules/password-recovery.js?v=2'"));
    assert.ok(page.includes("import('./modules/app-language.js')"));
    assert.match(page, /persistSession: false, autoRefreshToken: false, detectSessionInUrl: false/);
    assert.match(page, /<meta name="referrer" content="no-referrer">/);
    assert.match(page, /<form id="resetPassword" hidden>/);
    const script = page.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
    const scriptHash = createHash('sha256').update(script).digest('base64');
    assert.ok(page.includes("'sha256-" + scriptHash + "'"));
    assert.doesNotMatch(page, /__SBUILD_STAGING_/);
    assert.equal(sha256(await readFile(join(output, 'modules/password-recovery.js'))),
      'db496b2da4fda215ad3dad10d919d097bbcdc2986621e9c7cd014e16841c7df0');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
