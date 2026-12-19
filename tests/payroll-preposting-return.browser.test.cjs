const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('director returns a weekly approval for review before recording the payout', async () => {
  const browser = await launchBrowser();
  const project = { id: '00000000-0000-4000-8000-000000000131', name: 'Об’єкт перегляду' };
  const actor = { id: '00000000-0000-4000-8000-000000000132', aud: 'authenticated' };
  const accountant = '00000000-0000-4000-8000-000000000133';
  const worker = '00000000-0000-4000-8000-000000000134';
  const decisions = [];
  let releaseProjects;
  const projectsReady = new Promise(resolve => { releaseProjects = resolve; });
  const flow = await openPage(browser, async ({ method, pathname, body }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') {
      return { json: { access_token: 'mock', refresh_token: 'mock', expires_in: 3600, user: actor } };
    }
    if (method === 'GET' && pathname === '/auth/v1/user') return { json: actor };
    if (method === 'POST' && pathname.endsWith('/sbuild_weekly_payout_summary')) return { json: [] };
    if (method === 'POST' && pathname.endsWith('/sbuild_payroll_project_roster')) return { json: [] };
    if (method === 'POST' && pathname.endsWith('/sbuild_payroll_review_sheet')) {
      return { json: { duty: 'director', items: [
        { worker_id: worker, full_name: 'Робітник QA', earned_amount: 125, reviewed_amount: 125,
          reviewed_by: accountant, state: decisions.length ? 'returned' : 'approved', revision: decisions.length ? 5 : 4 },
      ] } };
    }
    if (method === 'POST' && pathname.endsWith('/sbuild_review_weekly_payroll')) {
      decisions.push(body);
      return { json: 5 };
    }
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
      if (pathname.endsWith('/sbuild_profiles')) return { json: [{ role: 'owner', active: true, full_name: 'Директор QA' }] };
      if (pathname.endsWith('/sbuild_projects')) { await projectsReady; return { json: [project] }; }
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
    await page.locator('#sbuildWeeklyFinance > summary').click();
    await page.locator('#weeklyFinanceDate').fill('2026-11-23');
    const panel = page.locator('#weeklyPayrollReview');
    await panel.locator('summary').click();
    assert.equal(await page.locator('#weeklyFinanceProject option').count(), 0);
    releaseProjects();
    await panel.getByText(/Робітник QA.*Погоджено/).waitFor();
    await panel.getByLabel('Примітка до рішення').fill('Потрібно звірити документи');
    await panel.getByRole('button', { name: 'Повернути бухгалтеру' }).click();
    await panel.getByText(/Робітник QA.*Повернено/).waitFor();
    assert.deepEqual(decisions, [{ p_project_id: project.id, p_week_start: '2026-11-23', p_worker_id: worker,
      p_expected_revision: 4, p_decision: 'return', p_note: 'Потрібно звірити документи' }]);
    assert.equal(flow.seen.some(request => request.pathname.endsWith('/sbuild_record_weekly_payout')), false);
    flow.assertClean();
  } finally {
    releaseProjects();
    await flow.context.close();
    await browser.close();
  }
});
