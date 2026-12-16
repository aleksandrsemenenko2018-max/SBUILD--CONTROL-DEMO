const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('shows a conditional manufacturer rate, compatibility, and a verified package locally', async () => {
  const browser = await launchBrowser();
  const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated' };
  const flow = await openPage(browser, ({ method, pathname }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') {
      return { json: { access_token: 'mock-access', refresh_token: 'mock-refresh', expires_in: 3600, user } };
    }
    if (method === 'GET' && pathname === '/auth/v1/user') return { json: user };
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
      return { json: pathname.endsWith('/sbuild_profiles') ? [{ full_name: 'QA', role: 'worker', active: true }] : [] };
    }
  });
  try {
    const { page } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill('guidance@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('nav [data-tab="reports"]').click();
    const catalog = page.locator('#materialReference');
    await catalog.locator(':scope > summary').click();
    await catalog.getByText('Армований захисний шар · 4–6 кг/м²').waitFor();
    await catalog.getByText('Мозаїка 5 × 5 см, шов 3 мм · 0,7 кг/м²').waitFor();

    const documentSearch = catalog.getByLabel('Документація виробника');
    await documentSearch.fill('CT-17');
    const documents = catalog.locator('[data-reference-products]');
    assert.equal(await documents.getByRole('heading', { level: 3 }).count(), 1);
    assert.match(await documents.getByRole('link', { name: 'Технічний лист' }).getAttribute('href'),
      /CERESIT-CT-17-uk_UA\.pdf$/);
    await documentSearch.fill('CT-170');
    await catalog.getByRole('status').filter({ hasText: 'немає підтвердженої документації' }).waitFor();
    await documentSearch.fill('');

    const pair = catalog.locator('select');
    await pair.nth(0).selectOption('uniflott');
    await pair.nth(1).selectOption('kurt');
    const answer = catalog.locator('[data-reference-result]');
    assert.match(await answer.innerText(), /крайками AK, SFK/);
    assert.match(await answer.getByRole('link').getAttribute('href'), /^https:\/\/knauf\.com\/api\/download-center/);
    await pair.nth(1).selectOption('ct325');
    assert.match(await answer.innerText(), /підтвердження в довіднику немає/);

    const primer = catalog.locator('[data-reference-primer]');
    await primer.locator('summary').click();
    await primer.getByLabel('Тип основи').selectOption('mineral');
    await primer.getByLabel('Вбирання основи').selectOption('absorbent');
    await primer.getByLabel('Стан основи').selectOption('prepared');
    await primer.getByRole('button', { name: 'Звірити умови застосування' }).click();
    await primer.getByText(/Вбирна мінеральна основа відповідає/).waitFor();
    assert.match(await primer.getByRole('link').getAttribute('href'), /CERESIT-CT-17-uk_UA\.pdf$/);
    await primer.getByLabel('Стан основи').selectOption('unchecked');
    assert.equal(await primer.getByText(/Вбирна мінеральна основа відповідає/).count(), 0);
    await primer.getByRole('button', { name: 'Звірити умови застосування' }).click();
    await primer.getByText(/підтвердження сумісності в довіднику немає/).waitFor();

    await primer.locator('select[name=primerProduct]').selectOption('ct16');
    await primer.getByLabel('Наступне покриття').selectOption('decorative');
    await primer.getByLabel('Стан основи').selectOption('prepared');
    await primer.getByRole('button', { name: 'Звірити умови застосування' }).click();
    await primer.getByText(/Підготовлена мінеральна основа під декоративну штукатурку/).waitFor();
    assert.match(await primer.getByRole('link').getAttribute('href'), /ceresit-ct-16/);

    const sequence = catalog.locator('[data-reference-cl51-sequence]');
    await sequence.locator('summary').click();
    await sequence.getByLabel('Умови').selectOption('interior-tiled-wet-room');
    await sequence.locator('select[name=substrate]').selectOption('prepared-mineral');
    await sequence.getByLabel('Основа проґрунтована CT 17').check();
    await sequence.getByLabel('Кути та проходи').selectOption('taped');
    await sequence.getByLabel('Другий шар уже розпочато').check();
    await sequence.getByRole('button', {name:'Перевірити наступний крок'}).click();
    await sequence.getByText(/Не продовжуйте/).waitFor();
    await sequence.getByLabel('Перший шар затвердів').check();
    await sequence.getByRole('button', {name:'Перевірити наступний крок'}).click();
    await sequence.getByText(/Позначки не замінюють огляд/).waitFor();
    const scan = catalog.locator('[data-reference-scan]');
    await scan.locator(':scope > summary').click();
    await scan.locator('[name="code"]').fill('4003982245694');
    await scan.locator('form button').click();
    assert.match(await scan.getByRole('status').innerText(), /Knauf Uniflott · 5 кг/);
    assert.ok(!flow.seen.some(request => request.pathname.startsWith('/functions/')));
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('CR 66 checks its own wet-layer sequence without transferring the CL 51 rule', async () => {
  const browser = await launchBrowser();
  const user = { id: '00000000-0000-4000-8000-000000000151', aud: 'authenticated' };
  const flow = await openPage(browser, ({ method, pathname }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') {
      return { json: { access_token: 'mock-access', refresh_token: 'mock-refresh', expires_in: 3600, user } };
    }
    if (method === 'GET' && pathname === '/auth/v1/user') return { json: user };
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
      return { json: pathname.endsWith('/sbuild_profiles') ? [{ full_name: 'QA', role: 'worker', active: true }] : [] };
    }
  });
  try {
    const { page } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill('guidance@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('nav [data-tab="reports"]').click();
    const catalog = page.locator('#materialReference');
    await catalog.locator(':scope > summary').click();
    await catalog.getByLabel('Документація виробника').fill('CR-66');
    const sequence = catalog.locator('[data-reference-cr66-sequence]');
    await sequence.locator('summary').click({ timeout: 1500 });
    const result = sequence.getByRole('status');
    const fresh = sequence.getByRole('radio', { name: 'Попередній шар ще свіжий' });
    await fresh.check();
    await result.getByText(/Підтвердьте підготовлену/).waitFor();
    await sequence.getByLabel('Підготовлена мінеральна основа була вологою, але не мокрою').check();
    await result.getByText(/компонентом B/).waitFor();
    await sequence.getByLabel('Суміш приготовано з компонентом B за технічним листом').check();
    await sequence.getByLabel('За проєктом і технічним листом потрібні кілька шарів CR 66').check();
    await sequence.getByRole('radio', { name: 'Попередній шар висох' }).check();
    await result.getByText(/Не наносіть наступний шар.*не дозволяє/).waitFor();
    await fresh.check();
    await result.getByText(/по свіжому.*перпендикулярно/).waitFor();
    const sheet = sequence.getByRole('link', { name: 'Український технічний лист CR 66' });
    assert.equal(await sheet.getAttribute('href'), 'https://datasheets.tdx.henkel.com/CERESIT-CR-66-uk_UA.pdf');
    assert.equal(flow.seen.some(request => request.pathname.startsWith('/functions/')), false);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});
