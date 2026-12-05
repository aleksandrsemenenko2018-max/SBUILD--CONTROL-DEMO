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
