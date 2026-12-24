const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('shows both movement prices to the active owner and clears them on project change', async () => {
  const browser = await launchBrowser();
  const owner = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated' };
  const worker = { id: '00000000-0000-4000-8000-000000000002', aud: 'authenticated' };
  const projects = [
    { id: '00000000-0000-4000-8000-000000000010', name: 'Склад А', status: 'active' },
    { id: '00000000-0000-4000-8000-000000000020', name: 'Склад Б', status: 'active' }
  ];
  const calls = [];
  const flows = [];

  async function openMaterials(user, role) {
    const flow = await openPage(browser, ({ method, pathname, body }) => {
      if (method === 'POST' && pathname === '/auth/v1/token') {
        return { json: { access_token: 'mock-access', refresh_token: 'mock-refresh', expires_in: 3600, user } };
      }
      if (pathname === '/auth/v1/user') return { json: user };
      if (pathname.endsWith('/rpc/sbuild_owner_inventory_price_history')) {
        calls.push({ user: user.id, body });
        if (body.p_project_id === projects[1].id) return { status: 403, json: { message: 'Access denied' } };
        return { json: [{
          id: '00000000-0000-4000-8000-000000000030', project_id: projects[0].id,
          created_at: '2026-12-12T09:00:00Z', material_name: 'Суміш', quantity: 2,
          unit: 'шт.', purchase_price: 24.35, customer_price: 39.10
        }] };
      }
      if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
        if (pathname.endsWith('/sbuild_profiles')) return { json: [{ full_name: role, role, active: true }] };
        if (pathname.endsWith('/sbuild_projects')) return { json: projects };
        return { json: [] };
      }
    });
    flows.push(flow);
    const { page } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill(role + '@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('nav button[data-tab="reports"]').first().click();
    await page.locator('#sbuildMaterials > summary').click();
    await page.locator('#matStock').filter({ hasText: 'Склад порожній' }).waitFor();
    return page;
  }

  try {
    const ownerPage = await openMaterials(owner, 'owner');
    await ownerPage.locator('summary').filter({ hasText: 'Ціни складських рухів' }).click();
    const prices = ownerPage.getByText('Закупівля за одиницю: 24,35 · Ціна замовнику за одиницю: 39,10');
    await prices.waitFor();
    await ownerPage.locator('#matProject').selectOption(projects[1].id);
    await ownerPage.getByText('Ціни недоступні. Access denied').waitFor();
    assert.equal(await prices.count(), 0);
    const workerPage = await openMaterials(worker, 'worker');
    assert.equal(await workerPage.locator('summary').filter({ hasText: 'Ціни складських рухів' }).isVisible(), false);
    assert.deepEqual(calls.map(({ user, body }) => [user, body.p_project_id]), [
      [owner.id, projects[0].id], [owner.id, projects[1].id]
    ]);
    for (const flow of flows) flow.assertClean();
  } finally {
    await browser.close();
  }
});
