const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('delegated foreman only sees server-eligible reports and finalizes through the RPC', async () => {
  const browser = await launchBrowser();
  const actor = { id: '10000000-0000-4000-8000-000000000001', aud: 'authenticated' };
  const project = { id: '10000000-0000-4000-8000-000000000002', name: 'Окремий об’єкт' };
  const allowed = { id: '10000000-0000-4000-8000-000000000003', description: 'Доступний звіт', status: 'submitted', approval_route: 'direct' };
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
      if (pathname.endsWith('/sbuild_work_reports') && searchParams.has('or')) {
        assert.match(searchParams.get('or'), /status\.eq\.submitted,approval_route\.eq\.direct/);
        assert.match(searchParams.get('or'), /status\.eq\.foreman_approved,approval_route\.eq\.two_stage/);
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

test('director enables direct approval for new reports using the project route form', async () => {
  const browser = await launchBrowser();
  const actor = { id: '10000000-0000-4000-8000-000000000011', aud: 'authenticated' };
  const project = { id: '10000000-0000-4000-8000-000000000012', name: 'Об’єкт маршруту' };
  const report = { id: '10000000-0000-4000-8000-000000000013', description: 'Прямий звіт',
    project_id: project.id, worker_id: '10000000-0000-4000-8000-000000000014',
    status: 'submitted', approval_route: 'direct', quantity: 1, unit: 'шт', work_date: '2026-11-30' };
  const writes = [];
  const approvals = [];
  let current = 'two_stage';
  const flow = await openPage(browser, ({ method, pathname, body }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') return { json: {
      access_token: 'synthetic', refresh_token: 'synthetic', expires_in: 3600, user: actor,
    } };
    if (method === 'GET' && pathname === '/auth/v1/user') return { json: actor };
    if (method === 'POST' && pathname.endsWith('/sbuild_get_work_approval_route')) return { json: current };
    if (method === 'POST' && pathname.endsWith('/sbuild_set_work_approval_route')) {
      writes.push(body);
      current = body.p_route;
      return { json: true };
    }
    if (method === 'POST' && pathname.endsWith('/sbuild_work_assignment_roster')) return { json: [] };
    if (method === 'POST' && pathname.endsWith('/sbuild_can_finalize_work_report')) return { json: true };
    if (method === 'POST' && pathname.endsWith('/sbuild_finalize_work_report')) {
      approvals.push(body);
      return { json: true };
    }
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
      if (pathname.endsWith('/sbuild_profiles')) return { json: [{ full_name: 'Директор QA', role: 'owner', active: true }] };
      if (pathname.endsWith('/sbuild_projects')) return { json: [project] };
      if (pathname.endsWith('/sbuild_work_reports')) return { json: approvals.length ? [] : [report] };
      return { json: [] };
    }
  });
  try {
    const { page } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill('director@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('nav [data-tab=reports]').click();
    const panel = page.locator('#reportDelegation');
    await panel.locator('summary').click();
    const form = panel.locator('[data-approval-route]');
    await form.getByLabel('Маршрут погодження нових звітів').selectOption('direct');
    await form.getByLabel('Підстава зміни маршруту').fill('Рішення директора');
    await Promise.all([
      page.waitForResponse(response => response.url().endsWith('/sbuild_set_work_approval_route') && response.ok()),
      form.getByRole('button', { name: 'Зберегти маршрут' }).click(),
    ]);
    await page.waitForFunction(() => {
      const form = document.querySelector('[data-approval-route]');
      return !form.hidden && form.elements.route.value === 'direct' && !form.elements.routeReason.value;
    });
    assert.deepEqual(writes, [{ p_project_id: project.id, p_route: 'direct', p_reason: 'Рішення директора' }]);
    await page.locator('#reports summary').filter({ hasText: /^Звіти та погодження$/ }).click();
    const list = page.locator('#reportList');
    const direct = list.getByRole('button', { name: 'Остаточно погодити напряму' });
    await direct.waitFor();
    assert.equal(await list.getByRole('button', { name: 'Погодити виконробом' }).count(), 0);
    page.once('dialog', dialog => dialog.accept());
    await direct.click();
    await direct.waitFor({ state: 'hidden' });
    assert.deepEqual(approvals, [{ p_report_id: report.id }]);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});
