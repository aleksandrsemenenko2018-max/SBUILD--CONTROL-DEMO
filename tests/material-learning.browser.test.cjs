const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { test } = require('node:test');
const { launchBrowser } = require('./browser-fixture.cjs');

test('searches material cards and reviews a lesson with a manufacturer source', async () => {
  const browser = await launchBrowser();
  const context = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const origin = 'http://learning.example.invalid';
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === '/') return route.fulfill({
        contentType: 'text/html',
        body: '<main id="learning"></main><script type="module">import { mountMaterialLearning } from "/modules/material-learning.js"; mountMaterialLearning(document.querySelector("main"));</script>',
      });
      if (!/^\/modules\/[\w-]+\.js$/u.test(url.pathname)) return route.abort();
      return route.fulfill({
        contentType: 'text/javascript',
        body: await readFile(path.resolve(__dirname, '..', '.' + url.pathname)),
      });
    });
    const page = await context.newPage();
    await page.goto(origin);
    const search = page.getByRole('searchbox');
    await search.fill('неіснуючий матеріал');
    assert.equal(await page.getByRole('status').first().textContent(), 'Карток за цим запитом немає.');
    await search.fill('CL51');
    await page.getByText('Ceresit CL 51 Express', { exact: false }).first().click();
    const source = page.getByRole('link', { name: 'Технічний лист виробника' });
    assert.equal(await source.getAttribute('href'), 'https://datasheets.tdx.henkel.com/CERESIT-CL-51-uk_UA.pdf');
    await page.getByText('Гідроізоляція під облицювання', { exact: true }).click();
    await page.getByRole('radio', { name: 'Для басейну' }).check();
    await page.getByRole('button', { name: 'Перевірити відповідь' }).click();
    assert.match(await page.getByRole('status').filter({ hasText: 'Спробуйте ще раз' }).textContent(), /крім басейнів/);
    await page.getByRole('radio', { name: 'Під облицювання у вологому приміщенні' }).check();
    await page.getByRole('button', { name: 'Перевірити відповідь' }).click();
    assert.match(await page.getByRole('status').filter({ hasText: 'Правильно' }).textContent(), /крім басейнів/);
    assert.equal(await page.getByRole('link', { name: 'Джерело виробника' }).getAttribute('href'),
      'https://datasheets.tdx.henkel.com/CERESIT-CL-51-uk_UA.pdf');
  } finally {
    await context.close();
    await browser.close();
  }
});
