const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('technical director sees only assigned projects and opens the existing quality controls', async () => {
  const browser = await launchBrowser();
  const actor = { id: '30000000-0000-4000-8000-000000000001', aud: 'authenticated' };
  const project = { id: '30000000-0000-4000-8000-000000000002', name: 'Технічний об’єкт', status: 'active' };
  const flow = await openPage(browser, ({ method, pathname }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') return { json: {
      access_token: 'mock', refresh_token: 'mock', expires_in: 3600, user: actor,
    } };
    if (pathname === '/auth/v1/user') return { json: actor };
    if (pathname.endsWith('/sbuild_profiles')) return { json: [{ full_name: 'Майстер QA', role: 'technical_director', active: true }] };
    if (pathname.endsWith('/sbuild_projects')) return { json: [project] };
    if (pathname.startsWith('/rest/v1/')) return { json: [] };
  });
  try {
    const { page } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill('technical@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    const cabinet = page.locator('#technicalDirectorHome');
    await cabinet.getByRole('heading', { name: 'Кабінет технічного директора' }).waitFor();
    await cabinet.getByText(project.name, { exact: true }).waitFor();
    assert.equal(await cabinet.locator('ul li').count(), 1);
    assert.equal(await page.locator('[data-open=finance]').isVisible(), false);
    assert.equal(await page.locator('#dashProjects').textContent(), '');
    await cabinet.getByRole('button', { name: 'Контроль якості' }).click();
    await page.locator('#sbuildControlAnalytics[open]').waitFor();
    assert.equal(await cabinet.isVisible(), false);
    assert.ok(!flow.seen.some(({ pathname }) => ['/sbuild_expenses', '/sbuild_owner_work_report_rates']
      .some(endpoint => pathname.endsWith(endpoint))));
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});
