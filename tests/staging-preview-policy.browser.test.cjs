const assert = require('node:assert/strict');
const { test } = require('node:test');
const { mkdtemp, readFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('generated staging CSP permits the exact app script and synthetic authentication', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'sbuild-staging-policy-'));
  const browser = await launchBrowser();
  try {
    const { buildStagingPreview } = await import('../scripts/build-staging-preview.mjs');
    const backend = 'https://abcdefghijklmnopqrst.supabase.co';
    const output = await buildStagingPreview(join(temp, 'preview'), backend, 'sb_publishable_synthetic_preview_key');
    const html = await readFile(join(output, 'app.html'));
    const flow = await openPage(browser, () => { throw new Error('A staging page cannot contact the production backend'); });
    try {
      const { page } = flow;
      const user = { id: '30000000-0000-4000-8000-000000000082', aud: 'authenticated' };
      const requests = [];
      await page.route(siteOrigin + '/app.html', route => route.fulfill({ contentType: 'text/html', body: html }));
      await page.route(backend + '/**', route => {
        const request = route.request();
        const { pathname } = new URL(request.url());
        const headers = { 'access-control-allow-origin': siteOrigin };
        requests.push(pathname);
        if (pathname === '/auth/v1/token' && request.method() === 'POST') return route.fulfill({
          headers, json: { access_token: 'mock', refresh_token: 'mock-refresh', expires_in: 3600, user },
        });
        if (pathname === '/auth/v1/user') return route.fulfill({ headers, json: user });
        if (pathname.endsWith('/sbuild_profiles')) return route.fulfill({
          headers, json: [{ full_name: 'Stage Policy QA', role: 'worker', active: true }],
        });
        return route.fulfill({ headers, json: [] });
      });
      await page.addInitScript(() => {
        window.policyViolations = [];
        document.addEventListener('securitypolicyviolation', event => {
          window.policyViolations.push([event.effectiveDirective, event.blockedURI]);
        });
      });
      await page.goto(siteOrigin + '/app.html');
      await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
      await page.locator('#email').fill('staging-policy@example.invalid');
      await page.locator('#password').fill('mock-password');
      await page.locator('#login button').first().click();
      await page.locator('#identity').filter({ hasText: 'Stage Policy QA' }).waitFor({ state: 'attached' });
      assert.ok(requests.includes('/auth/v1/token'));
      assert.deepEqual(await page.evaluate(() => window.policyViolations.filter(([type]) => type.startsWith('script-src') || type === 'connect-src')), []);
      flow.assertClean();
    } finally {
      await flow.context.close();
    }
  } finally {
    await browser.close();
    await rm(temp, { recursive: true, force: true });
  }
});
