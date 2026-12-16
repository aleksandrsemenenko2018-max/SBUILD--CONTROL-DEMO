const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { test } = require('node:test');
const { launchBrowser } = require('./browser-fixture.cjs');

test('volume recheck confirmation changes language without resubmitting or changing its report line', async () => {
  const source = name => readFile(join(__dirname, '..', 'modules', name), 'utf8');
  const encode = text => 'data:text/javascript;base64,' + Buffer.from(text).toString('base64');
  const language = encode(await source('app-language.js'));
  const rechecks = encode((await source('customer-volume-recheck.js')).replace('./app-language.js', language));
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    await page.setContent('<select data-app-language><option value="uk">UK</option><option value="en">EN</option><option value="ru">RU</option></select><div id="result"></div>');
    await page.evaluate(async ({ language, rechecks }) => {
      (await import(language)).mountAppLanguage({storage: null});
      const { appendCustomerRechecks } = await import(rechecks);
      globalThis.calls = [];
      appendCustomerRechecks({
        db: { async rpc(name, input) { globalThis.calls.push({ name, input }); return { data: true }; } },
        container: document.querySelector('#result'), project: 'synthetic-project', isCurrent: () => true,
        report: { period: {start:'2026-11-23'}, groups: [['Зона QA', [{description:'Оригінальна робота',quantity:'2',unit:'м²'}]]] }
      });
    }, {language, rechecks});
    const view = page.locator('#result');
    await view.getByText('Запитати перевірку обсягу', {exact:true}).click();
    await view.getByRole('button', {name:'Подати запит'}).click();
    await view.getByRole('status').filter({hasText:'Запит подано.'}).waitFor();
    await page.locator('[data-app-language]').selectOption('en');
    assert.equal(await view.getByText('Request a quantity recheck', {exact:true}).count(), 1);
    assert.equal(await view.getByRole('status').textContent(), 'Request submitted.');
    assert.equal(await view.getByRole('button', {name:'Submit request'}).isDisabled(), true);
    assert.match(await view.locator('p').textContent(), /Зона QA · Оригінальна робота · 2 м²/);
    await page.locator('[data-app-language]').selectOption('ru');
    assert.equal(await view.getByRole('status').textContent(), 'Запрос отправлен.');
    assert.deepEqual(await page.evaluate(() => globalThis.calls), [{
      name:'sbuild_request_customer_volume_recheck',
      input:{p_project_id:'synthetic-project',p_week_start:'2026-11-23',p_group_number:1,p_line_number:1}
    }]);
  } finally {
    await browser.close();
  }
});
