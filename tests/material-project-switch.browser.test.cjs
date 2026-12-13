const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('clears warehouse data and blocks submission while another project loads', async () => {
  const browser = await launchBrowser();
  const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated' };
  const projects = [
    { id: '00000000-0000-4000-8000-000000000010', name: 'Об’єкт А', status: 'active' },
    { id: '00000000-0000-4000-8000-000000000020', name: 'Об’єкт Б', status: 'active' }
  ];
  const zones = [
    { id: '00000000-0000-4000-8000-000000000011', name: 'Зона А' },
    { id: '00000000-0000-4000-8000-000000000021', name: 'Зона Б' }
  ];
  let finishLoading;
  const loading = new Promise(resolve => { finishLoading = resolve; });
  const flow = await openPage(browser, async ({ method, pathname, searchParams }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') {
      return { json: { access_token: 'mock-access', refresh_token: 'mock-refresh', expires_in: 3600, user } };
    }
    if (pathname === '/auth/v1/user') return { json: user };
    if (method !== 'GET' || !pathname.startsWith('/rest/v1/')) return;
    const second = searchParams.get('project_id') === 'eq.' + projects[1].id;
    if (pathname.endsWith('/sbuild_profiles')) return { json: [{ full_name: 'QA', role: 'owner', active: true }] };
    if (pathname.endsWith('/sbuild_projects')) return { json: projects };
    if (pathname.endsWith('/sbuild_zones')) {
      if (second) await loading;
      return { json: [zones[Number(second)]] };
    }
    if (pathname.endsWith('/sbuild_inventory_balances')) {
      return { json: [{ material_name: second ? 'Гіпс' : 'Цемент', quantity: 2, unit: 'міш.' }] };
    }
    return { json: [] };
  });
  try {
    const { page } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill('warehouse@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('[data-open="materials"]').click();
    const stock = page.locator('#matStock');
    await stock.filter({ hasText: 'Цемент' }).waitFor();
    await page.locator('#matZone').selectOption(zones[0].id);
    await page.locator('#matProject').selectOption(projects[1].id);
    assert.equal(await stock.textContent(), '');
    assert.equal(await page.locator('#matZone').inputValue(), '');
    assert.equal(await page.locator('#matRequestForm button').isDisabled(), true);
    assert.equal(await page.locator('#matMoveForm button').isDisabled(), true);
    finishLoading();
    await stock.filter({ hasText: 'Гіпс' }).waitFor();
    assert.equal(await page.locator('#matRequestForm button').isEnabled(), true);
    await page.locator('#matZone').selectOption(zones[1].id);
    flow.assertClean();
  } finally {
    finishLoading();
    await browser.close();
  }
});
