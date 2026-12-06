const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('worker explicitly links one compatible measurement to a scoped estimate ID', async () => {
  const browser = await launchBrowser();
  const actor = { id: '10000000-0000-4000-8000-000000008010', aud: 'authenticated' };
  const project = { id: '10000000-0000-4000-8000-000000008001', name: 'Об’єкт QA' };
  const item = { id: '10000000-0000-4000-8000-000000008101', description: 'Штукатурка',
    unit: 'м²', catalog_id: '10000000-0000-4000-8000-000000008111' };
  const lookups = [], submitted = [];
  const flow = await openPage(browser, ({ method, pathname, body }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') {
      return { json: { access_token: 'synthetic', refresh_token: 'synthetic', expires_in: 3600, user: actor } };
    }
    if (method === 'GET' && pathname === '/auth/v1/user') return { json: actor };
    if (method === 'POST' && pathname.endsWith('/sbuild_list_report_estimate_items')) {
      lookups.push(body);
      return { json: [item] };
    }
    if (method === 'POST' && pathname.endsWith('/sbuild_work_reports')) {
      submitted.push(body);
      return { json: [] };
    }
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
      if (pathname.endsWith('/sbuild_profiles')) return { json: [{ full_name: 'Працівник QA', role: 'worker', active: true }] };
      if (pathname.endsWith('/sbuild_projects')) return { json: [project] };
      return { json: [] };
    }
  });
  try {
    const { page } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill('worker@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('nav [data-tab=reports]').click();
    await page.getByText('＋ Новий звіт', { exact: true }).click();
    const form = page.locator('#reportForm');
    await form.locator('#reportProject').selectOption(project.id);
    await form.locator('[name=description]').fill('Штукатурка стіни');
    await form.locator('[name=quantity]').fill('8');
    await form.getByRole('button', { name: 'Показати позиції кошторису цієї зони' }).click();
    await form.locator('[data-estimate-item]').selectOption(item.id);
    assert.deepEqual(lookups, [{ p_project_id: project.id, p_zone_id: null }]);
    await form.locator('[name=unit]').selectOption('шт');
    await form.getByRole('button', { name: 'Надіслати звіт на погодження' }).click();
    assert.equal(submitted.length, 0);
    await form.locator('[name=unit]').selectOption('м²');
    await Promise.all([
      page.waitForResponse(response => new URL(response.url()).pathname === '/rest/v1/sbuild_work_reports' && response.request().method() === 'POST'),
      form.getByRole('button', { name: 'Надіслати звіт на погодження' }).click(),
    ]);
    assert.equal(submitted[0][0].estimate_item_id, item.id);
    assert.equal(submitted[0][0].catalog_id, item.catalog_id);
    assert.equal(submitted[0][0].quantity, 8);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});
