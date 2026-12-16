const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('accountant reviews an explicit weekly sheet without recording a payout', async () => {
  const browser = await launchBrowser();
  const project = { id: '00000000-0000-4000-8000-000000000101', name: 'Об’єкт перевірки' };
  const actor = { id: '00000000-0000-4000-8000-000000000102', aud: 'authenticated' };
  const worker = '00000000-0000-4000-8000-000000000103';
  let reviewed = false;
  const decisions = [];
  const flow = await openPage(browser, ({ method, pathname, body }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') {
      return { json: { access_token: 'mock', refresh_token: 'mock', expires_in: 3600, user: actor } };
    }
    if (method === 'GET' && pathname === '/auth/v1/user') return { json: actor };
    if (method === 'POST' && pathname.endsWith('/sbuild_weekly_payout_summary')) return { json: [] };
    if (method === 'POST' && pathname.endsWith('/sbuild_payroll_review_sheet')) {
      return { json: { duty: 'accountant', items: [
        { worker_id: worker, full_name: 'Тестовий виконавець', earned_amount: 125, missing_rate_count: 0,
          state: reviewed ? 'reviewed' : 'pending', revision: reviewed ? 1 : 0 },
      ] } };
    }
    if (method === 'POST' && pathname.endsWith('/sbuild_review_weekly_payroll')) {
      decisions.push(body);
      reviewed = true;
      return { json: 1 };
    }
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
      if (pathname.endsWith('/sbuild_profiles')) return { json: [{ role: 'accountant', active: true, full_name: 'Бухгалтер QA' }] };
      if (pathname.endsWith('/sbuild_projects')) return { json: [project] };
      return { json: [] };
    }
  });
  try {
    const { page } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill('accountant@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('nav [data-tab=reports]').click();
    await page.locator('#sbuildWeeklyFinance > summary').click();
    await page.locator('#weeklyFinanceDate').fill('2026-11-23');
    const panel = page.locator('#weeklyPayrollReview');
    await panel.locator('summary').click();
    await panel.getByLabel('Примітка до рішення').fill('Звірено з погодженими роботами.');
    await panel.getByRole('button', { name: 'Підтвердити перевірку' }).click();
    await panel.getByText(/Перевірено бухгалтером/).waitFor();
    assert.deepEqual(decisions, [{ p_project_id: project.id, p_week_start: '2026-11-23', p_worker_id: worker,
      p_expected_revision: 0, p_decision: 'account_review', p_note: 'Звірено з погодженими роботами.' }]);
    assert.equal(await panel.getByRole('button', { name: 'Погодити', exact: true }).count(), 0);
    assert.equal(flow.seen.some(request => request.pathname.endsWith('/sbuild_record_weekly_payout')), false);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('accountant can re-review drifted earnings and retry an idempotent correction proposal', async () => {
  const browser = await launchBrowser();
  const project = { id: '00000000-0000-4000-8000-000000000111', name: 'Об’єкт коригування' };
  const actor = { id: '00000000-0000-4000-8000-000000000112', aud: 'authenticated' };
  const worker = '00000000-0000-4000-8000-000000000113';
  const payout = '00000000-0000-4000-8000-000000000114';
  const decisions = [];
  const proposals = [];
  const flow = await openPage(browser, ({ method, pathname, body }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') {
      return { json: { access_token: 'mock', refresh_token: 'mock', expires_in: 3600, user: actor } };
    }
    if (method === 'GET' && pathname === '/auth/v1/user') return { json: actor };
    if (method === 'POST' && pathname.endsWith('/sbuild_weekly_payout_summary')) return { json: [] };
    if (method === 'POST' && pathname.endsWith('/sbuild_payroll_review_sheet')) {
      return { json: { duty: 'accountant', items: [
        { worker_id: worker, full_name: 'Виконавець', earned_amount: 130, missing_rate_count: 0,
          reviewed_amount: decisions.length ? 130 : 125,
          state: decisions.length ? 'reviewed' : 'approved', revision: decisions.length ? 3 : 2 },
      ] } };
    }
    if (method === 'POST' && pathname.endsWith('/sbuild_review_weekly_payroll')) {
      decisions.push(body);
      return { json: 3 };
    }
    if (method === 'POST' && pathname.endsWith('/sbuild_payroll_correction_journal')) {
      return { json: { duty: 'accountant', items: [
        { payout_id: payout, worker_id: worker, full_name: 'Виконавець', paid_amount_cents: 12500,
          adjustment_cents: 0, net_cents: 12500, history: proposals.length > 1 ? [
            { id: proposals[0].p_correction_id, delta_cents: -1234, state: 'proposed', reason: 'Уточнена сума' },
          ] : [] },
      ] } };
    }
    if (method === 'POST' && pathname.endsWith('/sbuild_propose_payroll_correction')) {
      proposals.push(body);
      if (proposals.length === 1) return { status: 503, json: { message: 'Ambiguous temporary failure' } };
      return { json: body.p_correction_id };
    }
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
      if (pathname.endsWith('/sbuild_profiles')) return { json: [{ role: 'accountant', active: true, full_name: 'Бухгалтер QA' }] };
      if (pathname.endsWith('/sbuild_projects')) return { json: [project] };
      return { json: [] };
    }
  });
  try {
    const { page } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill('accountant@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('#identity').filter({ hasText: 'Бухгалтер QA' }).waitFor({ state: 'attached' });
    await page.locator('nav [data-tab=reports]').click();
    await page.locator('#sbuildWeeklyFinance > summary').click();
    const projectPicker = page.locator('#weeklyFinanceProject');
    await projectPicker.locator('option').filter({ hasText: project.name }).waitFor({ state: 'attached' });
    await projectPicker.selectOption(project.id);
    await page.locator('#weeklyFinanceDate').fill('2026-11-23');
    const panel = page.locator('#weeklyPayrollReview');
    await panel.locator('summary').click();
    await panel.getByLabel('Примітка до рішення').fill('Перевірено змінену суму');
    await panel.getByRole('button', { name: 'Повторно перевірити' }).click();
    await panel.getByText(/Перевірено бухгалтером/).waitFor();
    assert.equal(decisions[0].p_expected_revision, 2);
    assert.equal(decisions[0].p_decision, 'account_review');
    assert.equal(flow.seen.some(request => request.pathname.endsWith('/sbuild_payroll_correction_journal')), false);

    await panel.getByRole('button', { name: 'Журнал коригувань виплат' }).click();
    const journal = panel.locator('[data-payroll-correction-journal]');
    await journal.getByLabel('Зміна суми зі знаком, грн').fill('-12,34');
    await journal.getByLabel('Підстава коригування').fill('Уточнена сума');
    await journal.getByRole('button', { name: 'Подати коригування' }).click();
    await journal.getByText(/Дію не підтверджено/).waitFor();
    await journal.getByRole('button', { name: 'Подати коригування' }).click();
    await journal.getByText(/Очікує рішення.*Уточнена сума/).waitFor();
    assert.equal(proposals.length, 2);
    assert.deepEqual(proposals[0], proposals[1]);
    assert.equal(proposals[0].p_delta_cents, -1234);
    assert.equal(proposals[0].p_payout_id, payout);
    assert.equal(proposals[0].p_project_id, project.id);
    assert.equal(await journal.getByRole('button', { name: 'Погодити коригування' }).count(), 0);
    assert.equal(flow.seen.some(request => request.pathname.endsWith('/sbuild_record_weekly_payout')), false);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('delegated approver decides a correction and keeps the original payout separate', async () => {
  const browser = await launchBrowser();
  const project = { id: '00000000-0000-4000-8000-000000000121', name: 'Об’єкт приймання' };
  const actor = { id: '00000000-0000-4000-8000-000000000122', aud: 'authenticated' };
  const worker = '00000000-0000-4000-8000-000000000123';
  const payout = '00000000-0000-4000-8000-000000000124';
  const proposal = '00000000-0000-4000-8000-000000000125';
  const proposedBy = '00000000-0000-4000-8000-000000000126';
  const decisions = [];
  let releaseReview;
  const reviewGate = new Promise(resolve => { releaseReview = resolve; });
  const flow = await openPage(browser, async ({ method, pathname, body }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') {
      return { json: { access_token: 'mock', refresh_token: 'mock', expires_in: 3600, user: actor } };
    }
    if (method === 'GET' && pathname === '/auth/v1/user') return { json: actor };
    if (method === 'POST' && pathname.endsWith('/sbuild_weekly_payout_summary')) return { json: [] };
    if (method === 'POST' && pathname.endsWith('/sbuild_payroll_review_sheet')) {
      await reviewGate;
      return { json: { duty: 'approver', items: [] } };
    }
    if (method === 'POST' && pathname.endsWith('/sbuild_payroll_correction_journal')) {
      return { json: { duty: 'approver', items: [
        { payout_id: payout, worker_id: worker, full_name: 'Виконавець', paid_amount_cents: 12500,
          adjustment_cents: decisions.length ? -500 : 0, net_cents: decisions.length ? 12000 : 12500, history: [
            { id: proposal, proposed_by: proposedBy, delta_cents: -500, revision: decisions.length ? 2 : 1,
              state: decisions.length ? 'approved' : 'proposed', reason: 'Звірення виплати',
              decision_note: decisions.length ? decisions[0].p_note : null, created_at: '2026-11-30T10:00:00Z' },
          ] },
      ] } };
    }
    if (method === 'POST' && pathname.endsWith('/sbuild_decide_payroll_correction')) {
      decisions.push(body);
      return { json: 2 };
    }
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
      if (pathname.endsWith('/sbuild_profiles')) return { json: [{ role: 'foreman', active: true, full_name: 'Делегат QA' }] };
      if (pathname.endsWith('/sbuild_projects')) return { json: [project] };
      return { json: [] };
    }
  });
  try {
    const { page } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill('delegate@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('nav [data-tab=reports]').click();
    await page.locator('#sbuildWeeklyFinance > summary').click();
    const projectPicker = page.locator('#weeklyFinanceProject');
    await projectPicker.locator('option').filter({ hasText: project.name }).waitFor({ state: 'attached' });
    await projectPicker.selectOption(project.id);
    await page.locator('#weeklyFinanceDate').fill('2026-11-23');
    const panel = page.locator('#weeklyPayrollReview');
    await panel.locator('summary').click();
    await panel.locator('[data-payroll-correction-open]').waitFor({ state: 'hidden' });
    releaseReview();
    await panel.getByRole('button', { name: 'Журнал коригувань виплат' }).click();
    const journal = panel.locator('[data-payroll-correction-journal]');
    const note = journal.getByLabel('Примітка до коригування');
    await note.fill('Звірив документи');
    await panel.dispatchEvent('toggle');
    const parentReload = page.waitForResponse(response => response.url().endsWith('/sbuild_weekly_payout_summary'));
    await page.locator('#weeklyFinanceDate').dispatchEvent('change');
    await parentReload;
    assert.equal(await note.inputValue(), 'Звірив документи');
    await journal.getByRole('button', { name: 'Погодити коригування' }).click();
    await journal.getByText(/Погоджено.*Звірення виплати.*Звірив документи/).waitFor();
    await journal.getByText(/Зафіксована сума · 125,00.*Скоригований підсумок · 120,00/).waitFor();
    assert.deepEqual(decisions, [{ p_project_id: project.id, p_correction_id: proposal,
      p_expected_revision: 1, p_approve: true, p_note: 'Звірив документи' }]);
    assert.equal(await journal.getByRole('button', { name: 'Подати коригування' }).count(), 0);
    assert.equal(flow.seen.some(request => request.pathname.endsWith('/sbuild_record_weekly_payout')), false);
    flow.assertClean();
  } finally {
    releaseReview();
    await flow.context.close();
    await browser.close();
  }
});
