const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('filters active and completed project cards without changing the available project scope', async () => {
  const browser = await launchBrowser();
  const owner = { id: '10000000-0000-4000-8000-000000000881', aud: 'authenticated' };
  const projects = [
    { id: '10000000-0000-4000-8000-000000000882', name: 'Новий будинок', address: 'Вулиця Шевченка 12', status: 'active' },
    { id: '10000000-0000-4000-8000-000000000883', name: 'Здана квартира', status: 'completed' },
    { id: '10000000-0000-4000-8000-000000000884', name: 'Старий об’єкт', status: 'archived' }
  ];
  try {
    const flow = await openPage(browser, ({ method, pathname, body }) => {
      if (method === 'POST' && pathname === '/auth/v1/token') return { json: {
        user: owner, access_token: 'mock-access', refresh_token: 'mock-refresh', token_type: 'bearer', expires_in: 3600
      } };
      if (method === 'POST' && pathname.endsWith('/sbuild_change_project_status')) {
        assert.deepEqual(body, { p_project_id: projects[0].id, p_expected: 'active', p_next: 'completed' });
        projects[0].status = 'completed';
        return { json: 'completed' };
      }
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

      const search = page.getByLabel('Пошук об’єктів');
      await search.fill('ШЕВЧЕНКА будинок');
      assert.equal(await list.locator('article:visible .sbuild-project-title').innerText(), 'Новий будинок');
      await filter.selectOption('completed');
      assert.equal(await list.locator('article:visible').count(), 0);
      await page.getByText('Немає об’єктів за вибраними умовами.').waitFor();
      await filter.selectOption('');
      await search.fill("об'єкт");
      assert.equal(await list.locator('article:visible .sbuild-project-title').innerText(), 'Старий об’єкт');
      await search.fill('');
      const sort = page.getByLabel('Сортування об’єктів');
      await sort.selectOption('az');
      assert.deepEqual(await list.locator('article:visible .sbuild-project-title').allTextContents(),
        ['Здана квартира', 'Новий будинок', 'Старий об’єкт']);
      await sort.selectOption('za');
      assert.deepEqual(await list.locator('article:visible .sbuild-project-title').allTextContents(),
        ['Старий об’єкт', 'Новий будинок', 'Здана квартира']);
      await sort.selectOption('');

      const first = list.locator('article').filter({ hasText: 'Новий будинок' });
      page.once('dialog', dialog => dialog.accept());
      await first.getByRole('button', { name: 'Позначити завершеним' }).click();
      await first.getByText('Завершений', { exact: true }).waitFor();
      await filter.selectOption('active');
      assert.equal(await list.locator('article:visible').count(), 0);
      await filter.selectOption('completed');
      assert.equal(await list.locator('article:visible').count(), 2);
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
