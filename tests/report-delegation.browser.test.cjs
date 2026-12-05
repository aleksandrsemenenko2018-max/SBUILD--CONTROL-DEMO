const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('delegated foreman only sees server-eligible reports and finalizes through the RPC', async () => {
  const browser = await launchBrowser();
  const actor = { id: '10000000-0000-4000-8000-000000000001', aud: 'authenticated' };
  const project = { id: '10000000-0000-4000-8000-000000000002', name: 'Окремий об’єкт' };
  const allowed = { id: '10000000-0000-4000-8000-000000000003', description: 'Доступний звіт' };
  const denied = { id: '10000000-0000-4000-8000-000000000004', description: 'Чужий етап' };
  const writes = [];
  const flow = await openPage(browser, ({ method, pathname, body, searchParams }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') return { json: {
      access_token: 'synthetic', refresh_token: 'synthetic', expires_in: 3600, user: actor,
    } };
    if (method === 'GET' && pathname === '/auth/v1/user') return { json: actor };
    if (method === 'POST' && pathname.endsWith('/sbuild_can_finalize_work_report')) return { json: body.p_report_id === allowed.id };
    if (method === 'POST' && pathname.endsWith('/sbuild_finalize_work_report')) {
      writes.push(body);
      return { json: true };
    }
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
      if (pathname.endsWith('/sbuild_profiles')) return { json: [{ full_name: 'Виконроб QA', role: 'foreman', active: true }] };
      if (pathname.endsWith('/sbuild_projects')) return { json: [project] };
      if (pathname.endsWith('/sbuild_work_reports') && searchParams.get('status') === 'eq.foreman_approved') {
        return { json: writes.length ? [] : [allowed, denied] };
      }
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
    const panel = page.locator('#reportDelegation');
    await panel.locator('summary').click();
    const finalize = panel.getByRole('button', { name: 'Остаточно погодити: Доступний звіт' });
    await finalize.waitFor();
    assert.equal(await panel.getByRole('button', { name: /Чужий етап/ }).count(), 0);
    assert.equal(await panel.getByRole('button', { name: 'Надати повноваження' }).count(), 0);
    page.once('dialog', dialog => dialog.accept());
    await finalize.click();
    await panel.getByRole('status').getByText(/Немає доступних звітів/).waitFor();
    assert.deepEqual(writes, [{ p_report_id: allowed.id }]);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});
