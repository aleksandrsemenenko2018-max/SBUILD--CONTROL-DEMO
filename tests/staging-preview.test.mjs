import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildStagingPreview, hasPrivilegedClientCredential } from '../scripts/build-staging-preview.mjs';

test('staging preview cannot use the production project and rewrites all public entry points', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'sbuild-stage-'));
  const output = join(parent, 'preview');
  const production = JSON.parse(await readFile(new URL('../sbuild-config.json', import.meta.url), 'utf8')).supabase_project;
  const realPage = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  const productionKey = /sb_publishable_[\w-]+/.exec(realPage)[0];
  const testUrl = 'https://abcdefghijklmnopqrst.supabase.co';
  const testKey = 'sb_publishable_synthetic_test_key';
  const sourceSha = '1234567890abcdef1234567890abcdef12345678';
  const run = (url, key) => buildStagingPreview(output, url, key, sourceSha);
  try {
    await assert.rejects(() => run('https://' + production + '.supabase.co', testKey));
    await assert.rejects(() => run(testUrl, productionKey));
    await assert.rejects(() => run(testUrl, 'sb_secret_synthetic_test_key'));
    await assert.rejects(() => run(testUrl + '.example.invalid', testKey));
    await assert.rejects(() => run('http://abcdefghijklmnopqrst.supabase.co', testKey));
    await assert.rejects(() => run(testUrl + '/auth/v1', testKey));
    await assert.rejects(() => buildStagingPreview(output,testUrl,testKey,'short'));
    await run(testUrl, testKey);
    const artifact = JSON.parse(await readFile(join(output, 'sbuild-build-manifest.json'), 'utf8'));
    assert.equal(artifact.sourceSha,sourceSha);
    assert.ok(artifact.files.some(row=>row.path==='app.html'));
    assert.ok(artifact.files.some(row=>row.path==='password-reset.html'));
    const ordinaryApp = await readFile(new URL('../app.html', import.meta.url), 'utf8');
    const stagedApp = await readFile(join(output, 'app.html'), 'utf8');
    assert.doesNotMatch(ordinaryApp, /href="\.\/password-reset\.html"/u);
    assert.match(stagedApp, /<a href="\.\/password-reset\.html">Відновити пароль<\/a>/u);
    assert.ok(artifact.files.some(row=>row.path==='sbuild-config.json'));
    assert.ok(artifact.files.some(row=>row.path==='modules/pwa.js'));
    for (const row of artifact.files) {
      const bytes=await readFile(join(output,row.path));
      assert.equal(bytes.length,row.bytes);
      assert.equal(createHash('sha256').update(bytes).digest('hex'),row.sha256);
    }
    assert.ok(!JSON.stringify(artifact).includes(testKey));
    for (const name of ['app.html', 'director.html', 'index.html', 'premium-dashboard.html']) {
      const html = await readFile(join(output, name), 'utf8');
      assert.ok(html.includes(testUrl));
      assert.ok(html.includes(testKey));
      assert.ok(!html.includes(production) && !html.includes(productionKey));
      assert.ok(!html.includes('t.me/SBuildControlBot'));
      const [, policy] = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/);
      const scripts = policy.split('; ').find(directive => directive.startsWith('script-src '));
      assert.ok(!scripts.includes('unsafe-inline'));
      assert.ok(policy.includes("connect-src 'self' https://esm.sh " + testUrl));
      for (const [, attrs, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
        if (!body.trim() || /(?:^|\s)src\s*=/i.test(attrs)) continue;
        assert.ok(scripts.includes("'sha256-" + createHash('sha256').update(body.replace(/\r\n?/g, '\n')).digest('base64') + "'"));
      }
    }
    const manifest = JSON.parse(await readFile(join(output, 'manifest.webmanifest'), 'utf8'));
    for (const icon of manifest.icons) {
      const published = await readFile(join(output, icon.src));
      assert.deepEqual(published, await readFile(new URL('../' + icon.src, import.meta.url)));
    }
    for (const path of ['service-worker.js', 'modules/pwa.js']) {
      assert.ok((await readFile(join(output, path), 'utf8')).length);
    }
    await assert.rejects(() => run(testUrl, testKey));
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});

test('client artifact guard detects privileged tokens without classifying public keys as privileged', () => {
  const sample = role => [
    Buffer.from(JSON.stringify({ alg:'HS256',typ:'JWT' })).toString('base64url'),
    Buffer.from(JSON.stringify({ role })).toString('base64url'),
    'synthetic_signature_not_a_credential',
  ].join('.');
  assert.equal(hasPrivilegedClientCredential(sample('service_role')),true);
  assert.equal(hasPrivilegedClientCredential(sample('supabase_admin')),true);
  assert.equal(hasPrivilegedClientCredential(sample('anon')),false);
  assert.equal(hasPrivilegedClientCredential('sb_secret_'+'fake_test_fixture_only'),true);
  assert.equal(hasPrivilegedClientCredential('sb_publishable_synthetic_test_key'),false);
  assert.equal(hasPrivilegedClientCredential('123456789:'+'SyntheticInvalidTestSignatureOnly'),true);
  assert.equal(hasPrivilegedClientCredential('sk-proj-'+'SyntheticInvalidOpenAIForThisTest'),true);
  assert.equal(hasPrivilegedClientCredential('provider=process.env.get("OPENAI_API_KEY")'),false);
});
