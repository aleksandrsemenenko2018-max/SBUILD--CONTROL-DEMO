import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

test('staging preview cannot use the production project and rewrites all public entry points', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'sbuild-stage-'));
  const output = join(parent, 'preview');
  const script = new URL('../scripts/build-staging-preview.mjs', import.meta.url);
  const production = JSON.parse(await readFile(new URL('../sbuild-config.json', import.meta.url), 'utf8')).supabase_project;
  const realPage = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  const productionKey = /sb_publishable_[\w-]+/.exec(realPage)[0];
  const testUrl = 'https://abcdefghijklmnopqrst.supabase.co';
  const testKey = 'sb_publishable_synthetic_test_key';
  const run = (url, key) => execFileSync(process.execPath, [script.pathname, output, url, key], { stdio: 'pipe' });
  try {
    assert.throws(() => run('https://' + production + '.supabase.co', testKey));
    assert.throws(() => run(testUrl, productionKey));
    assert.throws(() => run(testUrl, 'sb_secret_synthetic_test_key'));
    run(testUrl, testKey);
    for (const name of ['app.html', 'director.html', 'index.html', 'premium-dashboard.html']) {
      const html = await readFile(join(output, name), 'utf8');
      assert.ok(html.includes(testUrl));
      assert.ok(html.includes(testKey));
      assert.ok(!html.includes(production) && !html.includes(productionKey));
      assert.ok(!html.includes('t.me/SBuildControlBot'));
    }
    const manifest = JSON.parse(await readFile(join(output, 'manifest.webmanifest'), 'utf8'));
    for (const icon of manifest.icons) {
      const published = await readFile(join(output, icon.src));
      assert.deepEqual(published, await readFile(new URL('../' + icon.src, import.meta.url)));
    }
    for (const path of ['offline.html', 'service-worker.js', 'modules/pwa.js']) {
      assert.ok((await readFile(join(output, path), 'utf8')).length);
    }
    assert.throws(() => run(testUrl, testKey));
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});
