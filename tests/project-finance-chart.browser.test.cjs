const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

const user = { id: '00000000-0000-4000-8000-000000000101', aud: 'authenticated' };
const first = { id: '00000000-0000-4000-8000-000000000102', name: 'Об’єкт А', status: 'active' };
const second = { id: '00000000-0000-4000-8000-000000000103', name: 'Об’єкт Б', status: 'active' };
const start = '2024-01-31';
const end = '2024-02-29';
const entries = [
  { kind: 'customer_charge', amount_cents: '90000', occurred_on: '2024-01-31' },
  { kind: 'customer_payment', amount_cents: '35000', occurred_on: '2024-02-13' },
  { kind: 'customer_advance', amount_cents: '25000', occurred_on: '2024-02-29' },
  { kind: 'customer_refund', amount_cents: '5000', occurred_on: '2024-02-29' },
  { kind: 'transport_expense', amount_cents: '7543', occurred_on: '2024-01-31' },
  { kind: 'customer_charge', amount_cents: '77700', occurred_on: '2024-01-31', reversed: true },
  { kind: 'customer_charge', amount_cents: '44400', occurred_on: '2023-12-31' }
];

test('charts only the selected project and inclusive period and switches comparable metrics from loaded data', async () => {
  const browser = await launchBrowser();
  const filters = [];
  const materialQueries = [];
  let plan = null;
  const flow = await openPage(browser, async ({ method, pathname, searchParams, body }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') {
      return { json: { access_token: 'mock-access', refresh_token: 'mock-refresh', expires_in: 3600, user } };
    }
    if (method === 'GET' && pathname === '/auth/v1/user') return { json: user };
    if (pathname.endsWith('/sbuild_project_cost_plans')) {
      if (method === 'POST') {
        assert.equal(body.project_id, first.id);
        plan = body.planned_cents;
        return { status: 201, json: null };
      }
      return { json: plan === null ? [] : [{ planned_cents: plan }] };
    }
    if (method === 'POST' && pathname.endsWith('/rpc/sbuild_material_issue_margin')) {
      materialQueries.push(body);
      return { json: [{
        priced_issues: 2, unpriced_issues: 1, cost_cents: '2019',
        customer_value_cents: '2001', margin_cents: '-18'
      }] };
    }
    if (method === 'GET' && pathname.endsWith('/rpc/sbuild_worker_production_finance')) {
      assert.equal(searchParams.get('p_project_id'), second.id);
      assert.equal(searchParams.get('p_start'), start);
      assert.equal(searchParams.get('p_end'), end);
      return { json: [{ project_id: second.id, worker_id: user.id, full_name: 'Анна',
        known_gross: '123.45', report_count: 2, missing_rate_count: 1,
        production_by_unit: [{ unit: 'м²', quantity: 5.5 }] }] };
    }
    if (method === 'GET' && pathname.endsWith('/rpc/sbuild_owner_expense_summary')) return { json: { total_amount: 150 } };

    if (method !== 'GET' || !pathname.startsWith('/rest/v1/')) return;
    if (pathname.endsWith('/sbuild_profiles')) return { json: [{ full_name: 'QA Owner', role: 'owner', active: true }] };
    if (pathname.endsWith('/sbuild_projects')) {
      await new Promise(resolve => setTimeout(resolve, 400));
      return { json: [first, second] };
    }
    if (pathname.endsWith('/sbuild_project_finance_history') && searchParams.has('occurred_on')) {
      const project = searchParams.get('project_id');
      const dates = searchParams.getAll('occurred_on');
      filters.push({ dates, project, reversed: searchParams.get('reversed'), kind: searchParams.get('kind') });
      return {
        json: project === 'eq.' + first.id && dates.includes('gte.' + start) && dates.includes('lte.' + end)
          ? entries : []
      };
    }
    return { json: [] };
  }, { viewport: { width: 390, height: 844 } });
  try {
    const { page } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill('finance@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('[data-open="finance"]').click();
    const project = page.locator('#controlProject');
    await project.locator('option').filter({ hasText: first.name }).waitFor({ state: 'attached' });
    const costPlan = page.locator('#projectCostPlan');
    await costPlan.locator('summary').click();
    await costPlan.getByRole('status').filter({ hasText: 'ще не встановлено' }).waitFor();
    await costPlan.locator('[name="amount"]').fill('100,25');
    await costPlan.getByRole('button', { name: 'Записати бюджет' }).click();
    await costPlan.getByRole('status').filter({ hasText: 'Перевитрата' }).waitFor();
    assert.equal(plan, 10025);

    await page.locator('#projectLedger > summary').click();
    await page.locator('#projectLedgerChart > summary').click();

    const form = page.locator('#financeChartForm');
    await form.locator('[name="from"]').fill(start);
    await form.locator('[name="to"]').fill(end);
    await form.getByRole('button', { name: 'Показати період' }).click();
    await page.getByText(start + ' — ' + end + ' · За датою операції').waitFor();

    const result = page.locator('#financeChartResult');
    const axis = result.locator('.finance-chart-axis');
    assert.match(await axis.innerText(), /900,00/);
    await result.getByText('Таблиця даних').click();
    const table = result.getByRole('table');
    assert.equal(await table.locator('tbody tr').count(), 2);
    assert.match(await table.locator('tbody tr').nth(1).innerText(), /600,00/);
    assert.deepEqual(filters.at(-1), {
      dates: ['gte.' + start, 'lte.' + end], project: 'eq.' + first.id,
      reversed: 'eq.false', kind: 'neq.reversal'
    });

    const count = filters.length;
    await form.locator('[name="mode"]').selectOption('cash');
    await table.waitFor();
    const cash = await table.locator('tbody tr').nth(1).innerText();
    assert.match(cash, /350,00.*250,00.*50,00/s);
    assert.equal(filters.length, count);
    await form.locator('[name="mode"]').selectOption('transport');
    assert.match(await axis.innerText(), /75,43/);

    await project.selectOption(second.id);
    await result.getByText('Вибраний період не містить проведених операцій.').waitFor();
    assert.equal(filters.at(-1).project, 'eq.' + second.id);
    assert.equal(await result.locator('table').count(), 0);
    await form.locator('[name="mode"]').selectOption('material-issues');
    await result.getByText('Видачі з повними цінами: 2. Без підтверджених цін: 1.', { exact: false }).waitFor();
    assert.match(await result.getByText('Розрахункова маржа').innerText(), /-0,18/);
    assert.deepEqual(materialQueries, [{ p_project_id: second.id, p_start: start, p_end: end }]);
    await form.locator('[name="mode"]').selectOption('transport');
    await result.getByText('Вибраний період не містить проведених операцій.').waitFor();
    const workforce = page.locator('#workerProductionFinance');
    await workforce.locator('summary').click();
    await workforce.locator('[name="start"]').fill(start);
    await workforce.locator('[name="end"]').fill(end);
    await workforce.getByRole('button', { name: 'Показати нарахування' }).click();
    await workforce.getByText(/Анна.*5,5 м².*123,45.*Без ставки: 1/u).waitFor();
    await project.selectOption(first.id);
    await workforce.getByText(/Анна/).waitFor({ state: 'detached' });
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});
