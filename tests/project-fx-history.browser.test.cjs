const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('owner records and reopens an exact project FX quote after a lost acknowledgement', async () => {
  const browser = await launchBrowser();
  const user = { id: '30000000-0000-4000-8000-000000000021', aud: 'authenticated' };
  const project = { id: '30000000-0000-4000-8000-000000000022', name: 'Валютний об’єкт', status: 'active' };
  const writes = [];
  let quote;
  let role = 'owner';
  const flow = await openPage(browser, ({ method, pathname, body, searchParams }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') return { json: {
      access_token: 'mock', refresh_token: 'mock', expires_in: 3600, user,
    } };
    if (pathname === '/auth/v1/user') return { json: user };
    if (pathname.endsWith('/sbuild_profiles')) return { json: [{ full_name: 'FX QA', role, active: true }] };
    if (pathname.endsWith('/sbuild_projects')) return { json: [project] };
    if (pathname.endsWith('/sbuild_project_currency')) return { json: [{ currency: 'PLN', revision: 2 }] };
    if (pathname.endsWith('/sbuild_project_fx_quote_history')) {
      assert.equal(searchParams.get('p_project_id'), project.id);
      assert.equal(searchParams.get('p_currency'), 'PLN');
      assert.equal(searchParams.get('p_effective_on'), '2026-12-14');
      assert.equal(role, 'owner');
      return { json: quote ? [quote] : [] };
    }
    if (pathname.endsWith('/sbuild_record_project_fx_quote')) {
      writes.push(body);
      assert.equal(body.p_project_id, project.id);
      assert.equal(body.p_expected_revision, 0);
      assert.equal(body.p_uah_per_unit, '10.12345678');
      quote = { project_id: project.id, currency: 'PLN', quote_currency: 'UAH', effective_on: body.p_effective_on,
        revision: 1, uah_per_unit: body.p_uah_per_unit, source_label: body.p_source_label };
      return writes.length === 1 ? { abort: 'failed' } : { json: 1 };
    }
    if (pathname.startsWith('/rest/v1/')) return { json: [] };
  });
  try {
    const { page } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill('fx@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('nav [data-tab=projects]').click();
    const settings = page.locator('#projectCurrencySettings');
    await settings.locator(':scope > summary').click();
    const panel = page.locator('#projectFxHistory');
    await panel.locator('summary').click();
    await panel.getByLabel('Валюта курсу').selectOption('PLN');
    await panel.getByLabel('Дата курсу').fill('2026-12-14');
    const save = panel.getByRole('button', { name: 'Зафіксувати курс' });
    assert.equal(await save.isDisabled(), true);
    await panel.getByRole('button', { name: 'Показати історію курсу' }).click();
    await panel.getByText('Для цієї дати курс ще не зафіксовано.').waitFor();
    await panel.getByLabel('Гривень за одиницю').fill('10,12345678');
    await panel.getByLabel('Джерело курсу').fill('Тестовий курс НБУ');
    await save.click();
    await panel.getByText(/Збереження не підтверджено/).waitFor();
    await save.click();
    await panel.getByText('Курс збережено.', { exact: true }).waitFor();
    assert.deepEqual(writes[0], writes[1]);
    assert.deepEqual(await panel.locator('tbody td').allTextContents(), [
      '2026-12-14', '1', '10,12345678', 'Тестовий курс НБУ',
    ]);
    role = 'worker';
    await page.reload();
    await page.locator('#identity').filter({ hasText: 'Працівник' }).waitFor({ state: 'attached' });
    await page.locator('nav [data-tab=projects]').click();
    await settings.locator(':scope > summary').click();
    assert.equal(await panel.isVisible(), false);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});
