const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('commercial director opens scoped materials without owner finance controls', async () => {
  const browser = await launchBrowser();
  const actor = { id: '30000000-0000-4000-8000-000000000011', aud: 'authenticated' };
  const project = { id: '30000000-0000-4000-8000-000000000012', name: 'Комерційний об’єкт', status: 'active' };
  const flow = await openPage(browser, ({ method, pathname }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') return { json: {
      access_token: 'mock', refresh_token: 'mock', expires_in: 3600, user: actor,
    } };
    if (pathname === '/auth/v1/user') return { json: actor };
    if (pathname.endsWith('/sbuild_profiles')) return {
      json: [{ full_name: 'Керівник QA', role: 'commercial_director', active: true }],
    };
    if (pathname.endsWith('/sbuild_projects')) return { json: [project] };
    if (pathname.startsWith('/rest/v1/')) return { json: [] };
  });
  try {
    const { page } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill('commercial@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    const cabinet = page.locator('#commercialDirectorHome');
    await cabinet.getByRole('heading', { name: 'Кабінет комерційного директора' }).waitFor();
    await cabinet.getByText(project.name, { exact: true }).waitFor();
    assert.deepEqual(await cabinet.locator('ul li').allTextContents(), [project.name]);
    assert.equal(await page.locator('#ownerDashboardContents').isVisible(), false);
    assert.equal(await page.locator('#technicalDirectorHome').isVisible(), false);
    await cabinet.getByRole('button', { name: 'Матеріали', exact: true }).click();
    await page.locator('#sbuildMaterials[open]').waitFor();
    assert.deepEqual(await page.locator('#matProject option').evaluateAll(options =>
      options.filter(option => option.value).map(option => option.value)), [project.id]);
    assert.equal(await page.locator('#matExpenses').isVisible(), false);
    assert.ok(!flow.seen.some(({ pathname }) => ['/sbuild_expenses', '/sbuild_owner_work_report_rates']
      .some(endpoint => pathname.endsWith(endpoint))));
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});
