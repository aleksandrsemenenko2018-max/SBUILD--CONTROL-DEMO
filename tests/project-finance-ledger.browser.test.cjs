const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated' };
const project = { id: '00000000-0000-4000-8000-000000000011', name: 'Об’єкт QA', status: 'active' };
const recordEndpoint = '/rest/v1/rpc/sbuild_record_project_finance_entry';

test('records an advance once after an interrupted response and reverses it with a reason', async () => {
  const browser = await launchBrowser();
  const entries = new Map();
  const calls = [];
  const foreign=[];
  const quoteId='00000000-0000-4000-8000-0000000000aa';
  function mock({ method, pathname, body, searchParams }) {
    if (method === 'POST' && pathname === '/auth/v1/token') {
      return { json: { access_token: 'mock-access', refresh_token: 'mock-refresh', expires_in: 3600, user } };
    }
    if (method === 'GET' && pathname === '/auth/v1/user') return { json: user };
    if (method === 'POST' && pathname === recordEndpoint) {
      calls.push(body);
      if (!entries.has(body.p_id)) {
        const original = entries.get(body.p_reverses_entry_id);
        if (original) original.reversed = true;
        entries.set(body.p_id, {
          id: body.p_id, kind: body.p_kind, amount_cents: original?.amount_cents ?? body.p_amount_cents,
          occurred_on: body.p_occurred_on, description: body.p_description, reversed: false
        });
      }
      return calls.length === 1 ? { abort: 'failed' } : { json: body.p_id };
    }
    if (pathname.endsWith('/sbuild_project_fx_quote_history')) {
      assert.equal(body.p_project_id,project.id);
      assert.equal(body.p_currency,'USD');
      assert.equal(body.p_effective_on,'2026-01-05');
      return {json:[{operation_id:quoteId,project_id:project.id,currency:'USD',
        effective_on:'2026-01-05',uah_per_unit:'40.12345678',revision:1,source_label:'Synthetic quote'}]};
    }
    if (pathname.endsWith('/sbuild_record_foreign_customer_payment')) {
      foreign.push(body);
      entries.set(body.p_id,{id:body.p_id,kind:'customer_payment',description:body.p_description,
        amount_cents:49512,occurred_on:body.p_occurred_on,reversed:false});
      return {json:body.p_id};
    }
    if (pathname.endsWith('/sbuild_project_payment_currency_sources')) {
      return {json:foreign.map(entry=>({effective_on:entry.p_occurred_on,currency:entry.p_currency,
        original_minor:entry.p_original_minor,uah_per_unit:'40.12345678',quote_id:entry.p_quote_id}))};
    }
    if (pathname.endsWith('/sbuild_owner_company_ledger_period')) {
      assert.equal(searchParams.get('p_from'), '2026-11-01');
      assert.equal(searchParams.get('p_to'), '2026-11-30');
      const ledgerRow = { currency: 'UAH', charged_cents: '20000', paid_cents: '0', advance_cents: '0',
        refunded_cents: '0', transport_cents: '0' };
      return { json: [
        { ...ledgerRow, project_id: project.id, project_name: project.name },
        { ...ledgerRow, project_id: user.id, project_name: 'Другий об’єкт QA', charged_cents: '101' },
        ...Array.from({length: 78}, (_, i) => ({
          ...ledgerRow, project_id: '00000000-0000-4000-8000-' + (1000 + i).toString().padStart(12, '0'),
          project_name: `Об’єкт звірки QA ${i + 3}`, charged_cents: '0', paid_cents: '1',
        })),
      ] };
    }
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
      if (pathname.endsWith('/sbuild_profiles')) return { json: [{ full_name: 'QA Owner', role: 'owner', active: true }] };
      if (pathname.endsWith('/sbuild_projects')) return { json: [project] };
      if (pathname.endsWith('/sbuild_project_finance_history')) return { json: [...entries.values()] };
      if (pathname.endsWith('/sbuild_project_finance_balances')) {
        const advance = [...entries.values()].filter(entry => entry.kind === 'customer_advance' && !entry.reversed)
          .reduce((sum, entry) => sum + entry.amount_cents, 0);
        return { json: [{ charged_cents: '20000', advance_cents: String(advance) }] };
      }
      return { json: [] };
    }
  }

  const flow = await openPage(browser, mock, {viewport: {width: 1280, height: 800}});
  try {
    const { page } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill('finance@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('#identity').filter({ hasText: 'QA Owner' }).waitFor({ state: 'attached' });
    await page.locator('[data-open="finance"]').click();
    await page.locator('#projectLedger > summary').click();
    const form = page.locator('#projectLedgerForm');
    const submit = form.getByRole('button', { name: 'Записати операцію' });
    await form.locator('[name="kind"]').selectOption('customer_advance');
    await form.locator('[name="amount"]').fill('42,37');
    await form.locator('[name="description"]').fill('Аванс за роботу');
    await submit.click();
    await page.locator('#projectLedgerStatus').filter({ hasText: 'Не вдалося підтвердити запис.' }).waitFor();
    await submit.click();
    await page.locator('#projectLedgerHistory li').filter({ hasText: 'Аванс за роботу' }).waitFor();
    assert.equal(entries.size, 1);
    assert.deepEqual(calls[0], calls[1]);
    assert.equal(calls[0].p_project_id, project.id);
    assert.equal(calls[0].p_amount_cents, 4237);
    await page.locator('#projectLedgerSummary li').filter({ hasText: /Заборгованість замовника · 157,63/ }).waitFor();

    page.once('dialog', dialog => dialog.accept('Помилково записана операція'));
    await page.getByRole('button', { name: 'Сторнувати' }).click();
    await page.locator('#projectLedgerHistory li').filter({ hasText: 'Сторновано' }).waitFor();
    await page.locator('#projectLedgerSummary li').filter({ hasText: /Заборгованість замовника · 200,00/ }).waitFor();
    assert.equal(calls[2].p_reverses_entry_id, calls[0].p_id);
    assert.equal(calls[2].p_amount_cents, null);
    await form.locator('[name="kind"]').selectOption('customer_payment');
    await form.locator('[name="paymentCurrency"]').selectOption('USD');
    await form.locator('[name="occurredOn"]').fill('2026-01-05');
    await form.locator('[name="amount"]').fill('12,34');
    await form.locator('[name="description"]').fill('Тестова валютна оплата');
    await submit.click();
    await page.locator('#projectLedgerStatus').filter({hasText:'Завантажте й виберіть'}).waitFor();
    assert.deepEqual(foreign,[]);
    await form.getByRole('button',{name:'Завантажити курси цієї дати'}).click();
    await form.locator('[name="paymentQuote"]').selectOption(quoteId);
    page.once('dialog', async dialog=>{assert.match(dialog.message(),/495,12/u);await dialog.accept();});
    await submit.click();
    await page.locator('#projectLedgerHistory li').filter({hasText:'Тестова валютна оплата'}).waitFor();
    assert.equal(foreign.length,1);
    assert.equal(foreign[0].p_original_minor,1234);
    assert.equal(foreign[0].p_quote_id,quoteId);
    assert.equal(foreign[0].p_currency,'USD');
    assert.equal(foreign[0].p_amount_cents,undefined);
    await page.locator('#projectLedger').getByRole('button',{name:'Показати первинні валюти оплат'}).click();
    await page.locator('[data-payment-origin-rows] li').filter({hasText:/12,34 USD/}).waitFor();
    const company = page.locator('#companyRecordedLedger');
    await company.locator('summary').click();
    await company.locator('[name=from]').fill('2026-11-01');
    await company.locator('[name=to]').fill('2026-11-30');
    const readCompany = company.getByRole('button', { name: 'Показати операції компанії' });
    await readCompany.press('Enter');
    await company.getByText('Другий об’єкт QA', { exact: true }).waitFor();
    assert.match(await company.locator('tfoot').innerText(), /Разом за журналом.*201,01/su);
    const tableRegion = company.getByRole('region', { name: 'Проведені операції компанії' });
    const table = tableRegion.getByRole('table', { name: 'Операції за журналом компанії, UAH' });
    assert.equal(await table.getByRole('rowheader', { name: 'Другий об’єкт QA' }).count(), 1);
    assert.equal(await table.getByRole('columnheader').count(), 6);
    await readCompany.focus();
    await page.keyboard.press('Tab');
    assert.equal(await tableRegion.evaluate(element => element === document.activeElement), true);
    assert.equal(await tableRegion.evaluate(element => element.scrollHeight > element.clientHeight), true);
    await page.keyboard.press('PageDown');
    await page.waitForFunction(() => {
      const region = document.querySelector('#companyRecordedLedger [data-company-ledger-result]');
      return region.scrollTop > region.querySelector('caption').offsetHeight + region.querySelector('thead').offsetHeight;
    });
    const header = table.getByRole('columnheader').first();
    assert.ok(await header.evaluate(cell => {
      const region = cell.closest('[data-company-ledger-result]');
      return Math.abs(cell.getBoundingClientRect().top - region.getBoundingClientRect().top - region.clientTop) < 3;
    }), 'amount headings stay visible while paging the real app table');
    await page.keyboard.press('End');
    await page.waitForFunction(() => {
      const region = document.querySelector('#companyRecordedLedger [data-company-ledger-result]');
      return region.scrollHeight - region.clientHeight - region.scrollTop < 3;
    });
    assert.equal(await tableRegion.evaluate(element => element === document.activeElement), true);
    const lastRow = table.getByRole('rowheader', {name: 'Об’єкт звірки QA 80', exact: true});
    assert.ok(await lastRow.evaluate(cell => {
      const region = cell.closest('[data-company-ledger-result]');
      const rect = cell.getBoundingClientRect(), bounds = region.getBoundingClientRect();
      return rect.top >= bounds.top - 1 && rect.bottom <= bounds.bottom + 1;
    }), 'the last reconciliation row scrolls inside the table');
    assert.match(await table.locator('tfoot td').nth(1).innerText(), /0,78/u);
    const layout = await tableRegion.evaluate(element => ({
      width: element.getBoundingClientRect().right, viewport: innerWidth,
      moneyAlignment: getComputedStyle(element.querySelector('tbody td')).textAlign,
    }));
    assert.ok(layout.width <= layout.viewport);
    assert.equal(layout.moneyAlignment, 'right');
    await page.locator('[data-app-language]').selectOption('en');
    const english = company.getByRole('table', { name: 'Company ledger transactions, UAH' });
    await english.getByRole('columnheader', { name: 'Transport expenses' }).waitFor();
    assert.equal(await english.getByRole('rowheader', { name: 'Другий об’єкт QA' }).count(), 1);
    assert.match(await english.locator('tfoot').innerText(), /Ledger total.*201,01/su);
    assert.equal(await company.getByLabel('From').inputValue(), '2026-11-01');
    await page.locator('[data-app-language]').selectOption('ru');
    await company.getByRole('columnheader', { name: 'Оплаты', exact: true }).waitFor();
    assert.equal(calls.length, 3);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('owner can preview finance adjustments and cash forecasts without writing to the ledger', async () => {
  const browser = await launchBrowser();
  let savedDraft;
  let active = true;
  const flow = await openPage(browser, ({ method, pathname, body, searchParams }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') {
      return { json: { access_token: 'mock-access', refresh_token: 'mock-refresh', expires_in: 3600, user } };
    }
    if (method === 'GET' && pathname === '/auth/v1/user') return { json: user };
    if (pathname.endsWith('/sbuild_owner_estimate_worker_plan_fact')) {
      assert.equal(searchParams.get('p_project_id'), project.id);
      assert.equal(searchParams.get('p_limit'), '50');
      return { json: [
        { estimate_item_id: '00000000-0000-4000-8000-000000000051', description: 'Робота з перевищенням',
          unit: 'м²', planned_quantity: 20, actual_quantity: 18, planned_worker_cents: '10000',
          actual_worker_cents: '10125', actual_incomplete: false, approved_report_count: 2, currency: 'UAH' },
        { estimate_item_id: '00000000-0000-4000-8000-000000000052', description: 'Робота без фактичної ставки',
          unit: 'м²', planned_quantity: 20, actual_quantity: 8, planned_worker_cents: '10000',
          actual_worker_cents: null, actual_incomplete: true, approved_report_count: 1, currency: 'UAH' },
      ] };
    }
    if (pathname.endsWith('/sbuild_save_cash_projection_draft')) {
      assert.equal(body.p_project_id, project.id);
      assert.equal(body.p_expected_revision, 0);
      savedDraft = { revision: 1, opening_cents: body.p_opening_cents, movements: body.p_movements };
      return { json: 1 };
    }
    if (pathname.endsWith('/sbuild_compare_cash_projection_to_actual')) {
      assert.deepEqual(body,{p_project_id:project.id,p_revision:savedDraft.revision});
      return {json:savedDraft.movements.map((m,index)=>({
        line_number:index+1,forecast_date:m.date,direction:m.direction,amount_cents:String(m.amountCents),
        status:index===0?'single':'unmatched',ledger_id:null
      }))};
    }
    if (pathname.endsWith('/sbuild_get_cash_projection_draft')) {
      assert.equal(searchParams.get('p_project_id'), project.id);
      return { json: savedDraft ?? null };
    }
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
      if (pathname.endsWith('/sbuild_profiles')) return { json: [{ full_name: 'QA Owner', role: 'owner', active }] };
      if (pathname.endsWith('/sbuild_projects')) return { json: [project] };
      return { json: [] };
    }
  });
  try {
    const { page } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill('finance@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('#identity').filter({ hasText: 'QA Owner' }).waitFor({ state: 'attached' });
    await page.locator('[data-open="finance"]').click();
    const panel = page.locator('#financeAdjustmentPreview');
    await panel.locator('summary').click();
    await panel.locator('[name="direction"]').selectOption('cost_increase');
    await panel.locator('[name="method"]').selectOption('percentage');
    assert.equal(await panel.locator('[name="ratePercent"]').inputValue(), '');
    assert.equal(await panel.locator('[name="fixedAmount"]').isDisabled(), true);
    await panel.locator('[name="basisDescription"]').fill('Затверджена база прикладу');
    await panel.locator('[name="sourceReference"]').fill('Тестовий документ');
    await panel.locator('[name="basisAmount"]').fill('10,05');
    await panel.locator('[name="ratePercent"]').fill('10');
    await panel.getByRole('button').click();
    await panel.getByRole('status').filter({ hasText: /1,01.*погодження директора/ }).waitFor();
    const forecast = page.locator('#financeCashProjection');
    await forecast.locator('summary').click();
    await forecast.locator('[name=opening]').fill('1,00');
    await forecast.locator('[name=date]').fill('2026-12-08');
    await forecast.locator('[name=direction]').selectOption('outflow');
    await forecast.locator('[name=amount]').fill('1,50');
    const add = forecast.getByRole('button', { name: 'Додати в прогноз' });
    await add.click();
    await forecast.locator('[name=date]').fill('2026-12-31');
    await forecast.locator('[name=direction]').selectOption('inflow');
    await forecast.locator('[name=amount]').fill('0,80');
    await add.click();
    await forecast.locator('[name=amount]').fill('19,01');
    await add.click();
    await forecast.getByRole('button', { name: /Вилучити з прогнозу:.*19,01/ }).click();
    await forecast.getByText('Рух вилучено з чернетки. Збережіть прогноз.', { exact: true }).waitFor();
    await forecast.locator('[data-cash-period]').selectOption('month');
    await forecast.locator('li').filter({ hasText: /2026-12.*залишок 0,30.*мінімальний залишок −0,50/ }).waitFor();

    await forecast.getByRole('button', { name: 'Зберегти прогноз' }).click();
    await forecast.getByText('Прогноз збережено.', { exact: true }).waitFor();
    assert.equal(savedDraft.opening_cents, 100);
    assert.deepEqual(savedDraft.movements.map(row => row.amountCents), [150, 80]);
    await page.reload();
    await page.locator('[data-open="finance"]').click();
    await forecast.locator('summary').click();
    await forecast.getByRole('button', { name: 'Відкрити збережений прогноз' }).click();
    await forecast.getByText('Збережений прогноз відкрито.', { exact: true }).waitFor();
    assert.equal(await forecast.locator('[name=opening]').inputValue(), '1.00');
    await forecast.locator('li').filter({ hasText: /2026-12-31.*залишок 0,30/ }).waitFor();
    await forecast.getByRole('button',{name:'Порівняти з фактичними рухами'}).click();
    const compared=forecast.locator('[data-cash-compare-results]');
    await compared.getByText(/2026-12-08.*Один точний збіг/).waitFor();
    await compared.getByText(/2026-12-31.*Точного збігу немає/).waitFor();
    await forecast.getByText(/не змінює фактичний журнал/).waitFor();

    const estimateCosts = page.locator('#estimateWorkerCosts');
    await estimateCosts.locator('summary').click();
    const exceeded = estimateCosts.getByRole('row').filter({ hasText: 'Робота з перевищенням' });
    await exceeded.getByText('Перевищення', { exact: true }).waitFor();
    assert.deepEqual(await exceeded.getByRole('cell').allTextContents(),
      ['Робота з перевищенням', '18 / 20 м²', '100,00 грн', '101,25 грн', 'Перевищення']);
    const incomplete = estimateCosts.getByRole('row').filter({ hasText: 'Робота без фактичної ставки' });
    await incomplete.getByText('Неповні дані', { exact: true }).waitFor();
    await incomplete.getByText('Невідомо', { exact: true }).waitFor();

    active = false;
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.locator('#identity').filter({ hasText: 'очікує підтвердження адміністратором' }).waitFor({ state: 'attached' });
    assert.equal(await forecast.locator('li').count(), 0);
    assert.equal(await forecast.locator('[name=opening]').inputValue(), '');
    assert.equal(await forecast.isVisible(), false);
    assert.equal(await estimateCosts.getByText('Робота з перевищенням').count(), 0);

    assert.equal(flow.seen.some(request => request.pathname === recordEndpoint), false);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});
