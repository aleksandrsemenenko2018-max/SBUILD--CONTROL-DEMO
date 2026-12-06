const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('a worker restores project draft after reload without restoring rates or posting it', async () => {
  const browser = await launchBrowser();
  const actor = { id: '10000000-0000-4000-8000-000000000001', aud: 'authenticated' };
  const projects = [
    { id: '10000000-0000-4000-8000-000000000002', name: 'Об’єкт А' },
    { id: '10000000-0000-4000-8000-000000000003', name: 'Об’єкт Б' },
  ];
  const flow = await openPage(browser, ({ method, pathname }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') return { json: {
      access_token: 'synthetic', refresh_token: 'synthetic', expires_in: 3600, user: actor,
    } };
    if (method === 'GET' && pathname === '/auth/v1/user') return { json: actor };
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
      if (pathname.endsWith('/sbuild_profiles')) return { json: [{ full_name: 'QA', role: 'worker', active: true }] };
      if (pathname.endsWith('/sbuild_projects')) return { json: projects };
      return { json: [] };
    }
  });
  try {
    const { page } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill('qa@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('nav [data-tab=reports]').click();
    await page.getByText('＋ Новий звіт', { exact: true }).click();
    const form = page.locator('#reportForm');
    const project = form.locator('#reportProject');
    await project.selectOption(projects[0].id);
    await form.locator('[name=description]').fill('Штукатурка кімнати');
    await form.locator('[name=worker_rate]').fill('111');
    await form.locator('[name=quantity]').fill('12.5');
    await form.locator('#addMeasure').click();
    await form.locator('[name=unit]').last().selectOption('шт');
    await form.locator('[name=quantity]').last().fill('2');
    await form.locator('#reportDraftSave').click();
    await form.getByRole('status').getByText(/збережено/).waitFor();

    await page.reload();
    await page.locator('nav [data-tab=reports]').click();
    await page.getByText('＋ Новий звіт', { exact: true }).click();
    await project.selectOption(projects[1].id);
    assert.equal(await form.locator('#reportDraftRestore').isVisible(), false);
    await project.selectOption(projects[0].id);
    await form.locator('#reportDraftRestore').click();
    await form.getByRole('status').getByText(/відновлено/).waitFor();
    assert.equal(await form.locator('[name=description]').inputValue(), 'Штукатурка кімнати');
    assert.equal(await form.locator('[name=worker_rate]').inputValue(), '');
    assert.equal(await form.locator('[name=quantity]').first().inputValue(), '12.5');
    assert.equal(await form.locator('[name=quantity]').last().inputValue(), '2');
    assert.equal(await form.locator('[name=unit]').last().inputValue(), 'шт');
    assert.ok(!flow.seen.some(request => request.method === 'POST' && request.pathname.endsWith('/sbuild_work_reports')));
    await form.locator('#reportDraftDelete').click();
    assert.equal(await form.locator('#reportDraftRestore').isVisible(), false);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});
