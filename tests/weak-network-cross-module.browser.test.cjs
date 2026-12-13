const assert = require('node:assert/strict');
const { test } = require('node:test');
const { setTimeout: delay } = require('node:timers/promises');
const { devices } = require('playwright');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

const actor = { id: '59000000-0000-4000-8000-000000000001', aud: 'authenticated' };
const a = { id: '59000000-0000-4000-8000-000000000002', name: 'Об’єкт із затримкою' };
const b = { id: '59000000-0000-4000-8000-000000000003', name: 'Поточний об’єкт' };
const zoneA = { id: '59000000-0000-4000-8000-000000000004', name: 'Стара кімната' };
const zoneB = { id: '59000000-0000-4000-8000-000000000005', name: 'Поточна кімната' };
const reportDraftKey = 'sbuild:report-draft:v1:' + actor.id + ':' + b.id;
const draftText = 'Мій звіт для поточного об’єкта';

test('worker switches warehouse and report scope while old reads are delayed', { timeout: 45_000 }, async () => {
  const browser = await launchBrowser();
  let enabled = false;
  const stale = {
    report: Promise.withResolvers(),
    warehouse: Promise.withResolvers(),
  };
  const release = Promise.withResolvers();
  const releaseCurrentStock = Promise.withResolvers();
  const materialWrites = [];
  const privateReads = [];
  const flow = await openPage(browser, async ({ method, pathname, searchParams, body }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') return { json: {
      access_token: 'synthetic', refresh_token: 'synthetic', expires_in: 3600, user: actor,
    } };
    if (method === 'GET' && pathname === '/auth/v1/user') return { json: actor };
    if (method === 'POST' && pathname.endsWith('/sbuild_material_requests')) {
      materialWrites.push(body);
      return { status: 201, json: [] };
    }
    if (method !== 'GET' || !pathname.startsWith('/rest/v1/')) return;
    if (pathname.endsWith('/sbuild_profiles')) return { json: [{ full_name: 'Тестовий працівник', role: 'worker', active: true }] };
    if (pathname.endsWith('/sbuild_projects')) return { json: [a, b] };
    if (/sbuild_(?:owner_expense_summary|material_budgets)$/.test(pathname)) {
      privateReads.push(pathname);
      return { status: 403, json: { message: 'Synthetic private finance access denied' } };
    }
    const project = searchParams.get('project_id');
    const current = project === 'eq.' + b.id;
    const prior = project === 'eq.' + a.id;
    const reportZones = pathname.endsWith('/sbuild_zones') &&
      searchParams.get('select') === 'id,name,parent_id' && searchParams.get('order') === 'name.asc';
    if (pathname.endsWith('/sbuild_zones') && (current || prior)) {
      if (enabled && reportZones) {
        if (prior) {
          stale.report.resolve();
          await release.promise;
          await delay(600);
        } else await delay(180);
      }
      return { json: [current ? zoneB : zoneA] };
    }
    if (pathname.endsWith('/sbuild_inventory_balances') && (current || prior)) {
      if (enabled) {
        if (prior) {
          stale.warehouse.resolve();
          await release.promise;
          await delay(750);
        } else {
          await releaseCurrentStock.promise;
          await delay(320);
        }
      }
      return { json: [{ material_name: current ? 'Гіпс поточного об’єкта' : 'Цемент старого об’єкта', unit: 'кг', quantity: 9 }] };
    }
    return { json: [] };
  }, devices['Pixel 7']);

  try {
    const { page } = flow;
    await flow.context.addInitScript(({ key, draft, zone }) => {
      sessionStorage.setItem(key, JSON.stringify({
        description: draft, zone, measures: [{ unit: 'м²', quantity: '7.5' }],
      }));
    }, { key: reportDraftKey, draft: draftText, zone: zoneB.id });
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill('weak-network@example.invalid');
    await page.locator('#password').fill('synthetic-password');
    await page.locator('#login button').first().click();
    await page.locator('nav [data-tab=reports]').click();
    await page.getByText('＋ Новий звіт', { exact: true }).click();
    await page.locator('#sbuildMaterials > summary').click();

    const form = page.locator('#reportForm');
    const reportProject = form.locator('#reportProject');
    const reportZone = form.locator('#reportZone');
    const description = form.locator('[name=description]');
    const draftRestore = form.locator('#reportDraftRestore');
    const warehouse = page.locator('#sbuildMaterials');
    const stock = warehouse.locator('#matStock');
    const warehouseProject = warehouse.locator('#matProject');
    const requestForm = warehouse.locator('#matRequestForm');
    await stock.filter({ hasText: 'Цемент старого об’єкта' }).waitFor();
    await reportProject.selectOption(b.id);
    await reportZone.locator('option').filter({ hasText: zoneB.name }).waitFor({ state: 'attached' });

    enabled = true;
    await reportProject.selectOption(a.id);
    await warehouse.locator('#matReload').click();
    await Promise.all([stale.report.promise, stale.warehouse.promise]);
    assert.equal(await draftRestore.isVisible(), false);

    // B must become usable within 2 s, with A still held until both B views render.
    await warehouseProject.selectOption(b.id);
    assert.equal(await requestForm.locator('button').isDisabled(), true);
    assert.equal(await stock.textContent(), '');
    releaseCurrentStock.resolve();
    await stock.filter({ hasText: 'Гіпс поточного об’єкта' }).waitFor({ timeout: 2_000 });
    await reportProject.selectOption(b.id);
    await reportZone.locator('option').filter({ hasText: zoneB.name }).waitFor({ state: 'attached', timeout: 2_000 });
    await draftRestore.click();
    await form.locator('#reportDraftStatus').filter({ hasText: /відновлено/ }).waitFor({ timeout: 2_000 });
    assert.equal(await description.inputValue(), draftText);
    assert.equal(await reportZone.inputValue(), zoneB.id);

    const lateResponses = [
      page.waitForResponse(response => {
        const url = new URL(response.url());
        return url.pathname.endsWith('/sbuild_zones') && url.searchParams.get('project_id') === 'eq.' + a.id;
      }),
      page.waitForResponse(response => {
        const url = new URL(response.url());
        return url.pathname.endsWith('/sbuild_inventory_balances') && url.searchParams.get('project_id') === 'eq.' + a.id;
      }),
    ];
    release.resolve();
    for (const pending of lateResponses) {
      const response = await pending;
      assert.equal(response.ok(), true, 'Stale response completes successfully');
      assert.equal(await response.finished(), null);
    }
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.deepEqual(await reportZone.locator('option').allTextContents(), ['Без зони', zoneB.name]);
    assert.equal(await reportZone.inputValue(), zoneB.id);
    assert.equal(await description.inputValue(), draftText);
    assert.equal(await form.locator('[name=quantity]').inputValue(), '7.5');
    assert.match(await stock.textContent(), /Гіпс поточного об’єкта/);
    assert.doesNotMatch(await stock.textContent(), /Цемент старого об’єкта/);
    assert.equal(await warehouse.locator('#matBudgetForm').isVisible(), false);
    assert.equal(await warehouse.locator('#matExpenseForm').isVisible(), false);
    assert.deepEqual(privateReads, []);

    await warehouse.locator('#matZone').selectOption(zoneB.id);
    await requestForm.locator('[name=material]').fill('Гіпс');
    await requestForm.locator('[name=work]').fill('Оздоблення');
    await requestForm.locator('[name=unit]').fill('кг');
    await requestForm.locator('[name=qty]').fill('9');
    await requestForm.locator('button').click();
    await warehouse.locator('#matStatus').filter({ hasText: 'Заявку створено' }).waitFor();
    assert.deepEqual(materialWrites.map(({ project_id, zone_id, requested_by }) =>
      [project_id, zone_id, requested_by]), [[b.id, zoneB.id, actor.id]]);
    assert.ok(!flow.seen.some(({ method, pathname }) => method === 'POST' && /work_reports/.test(pathname)));
    flow.assertClean();
  } finally {
    release.resolve();
    releaseCurrentStock.resolve();
    await flow.context.close();
    await browser.close();
  }
});
