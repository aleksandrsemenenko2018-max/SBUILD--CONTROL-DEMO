const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('switches the sign-in, phone registration and worker navigation across three UI languages', async () => {
  const browser = await launchBrowser();
  const user = { id: '10000000-0000-4000-8000-000000000801', aud: 'authenticated' };
  try {
    const flow = await openPage(browser, ({ method, pathname }) => {
      if (method === 'POST' && pathname === '/auth/v1/token') return { json: {
        user, access_token: 'mock-access', refresh_token: 'mock-refresh', token_type: 'bearer', expires_in: 3600
      } };
      if (method === 'GET' && pathname === '/auth/v1/user') return { json: user };
      if (method === 'GET' && pathname === '/rest/v1/sbuild_profiles') {
        return { json: [{ role: 'worker', active: true, full_name: 'QA Worker' }] };
      }
      if (method === 'GET' && pathname === '/rest/v1/sbuild_projects') return { json: [{
        id: '10000000-0000-4000-8000-000000000802', name: 'Об’єкт QA', address: 'Вулиця QA', status: 'active',
      }] };
      if (method === 'GET' && pathname.startsWith('/rest/v1/')) return { json: [] };
    });
    try {
      const { page } = flow;
      await page.goto(siteOrigin + '/app.html');
      await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
      const language = page.locator('[data-app-language]');
      assert.equal(await language.inputValue(), 'uk');
      await language.selectOption('en');
      await page.getByRole('heading', { name: 'Sign in' }).waitFor();
      await page.getByRole('button', { name: 'Create a worker account' }).click();
      await page.getByRole('heading', { name: 'Worker registration' }).waitFor();
      await page.locator('#signupMethod').selectOption('phone');
      await page.getByRole('button', { name: 'Get SMS code' }).waitFor();
      assert.equal(await page.locator('#signupEmail').evaluate(control => control.required), false);
      assert.equal(await page.locator('#signupPassword').evaluate(control => control.required), false);
      await language.selectOption('ru');
      await page.getByRole('button', { name: 'Получить SMS-код' }).waitFor();
      await page.reload();
      await page.getByRole('heading', { name: 'Вход' }).waitFor();
      assert.equal(await language.inputValue(), 'ru');
      await language.selectOption('en');
      await page.locator('#email').fill('language@example.invalid');
      await page.locator('#password').fill('mock-password');
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await page.locator('#identity').filter({ hasText: 'QA Worker · Worker' }).waitFor({ state: 'attached' });
      await page.locator('#headerProfile').click();
      await page.locator('#headerPopover').filter({ hasText: 'QA Worker · Worker' }).waitFor();
      await page.getByRole('button', { name: 'Projects', exact: true }).waitFor();
      await page.locator('#headerProfile').click();
      await page.getByRole('button', { name: 'Projects', exact: true }).click();
      const projectSearch = page.getByLabel('Search projects');
      await projectSearch.fill('Вулиця');
      await page.locator('#projectList').getByText('Active', { exact: true }).waitFor();
      await language.selectOption('ru');
      assert.equal(await page.getByLabel('Поиск объектов').inputValue(), 'Вулиця');
      await page.locator('#projectList').getByText('Активный', { exact: true }).waitFor();
      await page.locator('#projectList').getByText('Вулиця QA', { exact: true }).waitFor();
      await language.selectOption('en');
      await page.getByRole('button', { name: 'Reports', exact: true }).click();
      await page.getByText('＋ New report', { exact: true }).click();
      const report = page.locator('#reportForm');
      await report.getByLabel('Kind of work').fill('Текст чернетки без перекладу');
      await report.getByRole('button', { name: 'Submit report for approval' }).waitFor();
      await language.selectOption('ru');
      assert.equal(await report.getByLabel('Вид работы').inputValue(), 'Текст чернетки без перекладу');
      await report.getByRole('button', { name: 'Отправить отчёт на согласование' }).waitFor();
      await language.selectOption('uk');
      assert.equal(await report.getByLabel('Вид роботи').inputValue(), 'Текст чернетки без перекладу');
      await page.locator('#headerProfile').click();
      await page.locator('#headerPopover').filter({ hasText: 'QA Worker · Працівник' }).waitFor();
      assert.equal(await page.locator('html').getAttribute('lang'), 'uk');
      assert.equal(await page.evaluate(() => localStorage.getItem('sbuild:ui-language:v1')), 'uk');
      assert.equal(flow.seen.filter(request => request.method === 'POST').length, 1);
      flow.assertClean();
    } finally {
      await flow.context.close();
    }
  } finally {
    await browser.close();
  }
});
