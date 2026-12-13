const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('filters active and completed project cards without changing the available project scope', async () => {
  const browser = await launchBrowser();
  const owner = { id: '10000000-0000-4000-8000-000000000881', aud: 'authenticated' };
  const projects = [
    { id: '10000000-0000-4000-8000-000000000882', name: 'Новий будинок', status: 'active' },
    { id: '10000000-0000-4000-8000-000000000883', name: 'Здана квартира', status: 'completed' },
    { id: '10000000-0000-4000-8000-000000000884', name: 'Старий об’єкт', status: 'archived' }
  ];
  try {
    const flow = await openPage(browser, ({ method, pathname }) => {
      if (method === 'POST' && pathname === '/auth/v1/token') return { json: {
        user: owner, access_token: 'mock-access', refresh_token: 'mock-refresh', token_type: 'bearer', expires_in: 3600
      } };
      if (method === 'GET' && pathname === '/auth/v1/user') return { json: owner };
      if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
        if (pathname.endsWith('/sbuild_profiles')) return { json: [{ role: 'owner', active: true, full_name: 'QA Owner' }] };
        if (pathname.endsWith('/sbuild_projects')) return { json: projects };
        return { json: [] };
      }
    });
    try {
      const { page } = flow;
      await page.goto(siteOrigin + '/app.html');
      await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
      await page.locator('#email').fill('project-status@example.invalid');
      await page.locator('#password').fill('mock-password');
      await page.locator('#login button').first().click();
      await page.locator('nav [data-tab="projects"]').click();
      const list = page.locator('#projectList');
      await list.getByText('Здана квартира').waitFor();
      assert.equal(await list.locator('article:visible').count(), 3);
      const filter = page.locator('#projectStatusFilter');
      await filter.selectOption('completed');
      await list.getByText('Завершений', { exact: true }).waitFor();
      assert.equal(await list.locator('article:visible .sbuild-project-title').innerText(), 'Здана квартира');
      await filter.selectOption('active');
      assert.equal(await list.locator('article:visible .sbuild-project-title').innerText(), 'Новий будинок');
      await filter.selectOption('');
      assert.equal(await list.locator('article:visible').count(), 3);

      await page.locator('nav [data-tab="reports"]').click();
      await page.getByText('＋ Новий звіт', { exact: true }).click();
      const ids = await page.locator('#reportProject option[data-project]').evaluateAll(options => options.map(option => option.value));
      assert.deepEqual(ids, projects.map(project => project.id));
      assert.equal(flow.seen.filter(request => request.method === 'PATCH' || request.method === 'PUT').length, 0);
      flow.assertClean();
    } finally {
      await flow.context.close();
    }
  } finally {
    await browser.close();
  }
});
