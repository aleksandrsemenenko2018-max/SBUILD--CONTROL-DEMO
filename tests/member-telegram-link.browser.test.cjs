const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('an active staff member opens and revokes a private chat link without sending messages', async () => {
  const browser = await launchBrowser();
  const user = { id: '30000000-0000-4000-8000-000000000083', aud: 'authenticated' };
  const code = 'b'.repeat(32);
  let linked = false;
  const flow = await openPage(browser, ({ method, pathname }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') return { json: {
      access_token: 'mock', refresh_token: 'mock-refresh', expires_in: 3600, user,
    } };
    if (pathname === '/auth/v1/user') return { json: user };
    if (pathname.endsWith('/sbuild_profiles')) return {
      json: [{ full_name: 'Працівник QA', role: 'worker', active: true }],
    };
    if (pathname.endsWith('/sbuild_member_telegram_link_ready')) return { json: linked };
    if (pathname.endsWith('/sbuild_begin_member_telegram_link')) return { json: [{ code }] };
    if (pathname.endsWith('/sbuild_disconnect_member_telegram')) {
      linked = false;
      return { json: true };
    }
    if (pathname.startsWith('/rest/v1/')) return { json: [] };
  });
  try {
    const { page } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill('member-link@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    const panel = page.locator('#memberTelegramLink');
    await panel.locator('summary').click();
    await panel.getByText('Telegram не підключено.', { exact: true }).waitFor();
    await panel.getByRole('button', { name: 'Підключити Telegram' }).click();
    await panel.locator('code').filter({ hasText: '/start sbuild_member_' + code }).waitFor();
    const url = new URL(await panel.getByRole('link', { name: 'Відкрити бот Telegram' }).getAttribute('href'));
    assert.equal(url.origin, 'https://t.me');
    assert.equal(url.searchParams.get('start'), 'sbuild_member_' + code);
    linked = true;
    await panel.getByRole('button', { name: 'Перевірити прив’язку' }).click();
    await panel.getByText('Telegram підключено.', { exact: true }).waitFor();
    assert.equal(await panel.locator('code').textContent(), '');
    await panel.getByRole('button', { name: 'Відкликати прив’язку' }).click();
    await panel.getByText('Прив’язку Telegram відкликано.', { exact: true }).waitFor();
    assert.equal(await panel.getByRole('button', { name: 'Відкликати прив’язку' }).count(), 0);
    assert.equal(await panel.locator('code').textContent(), '');
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});
