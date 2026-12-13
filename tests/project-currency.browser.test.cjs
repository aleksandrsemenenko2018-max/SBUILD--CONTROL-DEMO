const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('project currency preferences retry the same revision and fail closed across project and role changes', async () => {
  const browser = await launchBrowser();
  try {
    const flow = await openPage(browser);
    try {
      const { page } = flow;
      await page.route(siteOrigin + '/project-currency-fixture.html', route => route.fulfill({
        contentType: 'text/html; charset=utf-8', body: '<details data-project-currency hidden></details>'
      }));
      await page.goto(siteOrigin + '/project-currency-fixture.html');
      await page.evaluate(async () => {
        const { mountProjectCurrency } = await import('/modules/project-currency.js');
        const current = { A: { currency: 'UAH', revision: 0 }, B: { currency: 'EUR', revision: 1 } };
        const operations = new Map();
        const events = [];
        const calls = [];
        let lostResponse = true;
        let missingWrite = false;
        window.scope = (projectId, role = 'owner') => ({
          actor: role + '-id', profile: { active: true, role }, projectId
        });
        window.externalChange = () => { current.A = { currency: 'USD', revision: 2 }; };
        window.removeWrite = () => { missingWrite = true; };
        window.calls = calls;
        window.events = events;
        document.addEventListener('sbuild:project-currency', event => events.push(event.detail));
        window.controller = mountProjectCurrency({
          panel: document.querySelector('details'),
          sb: {
            async rpc(name, params) {
              if (name === 'sbuild_project_currency') {
                return params.p_project_id === 'missing'
                  ? { error: { code: 'PGRST202' } }
                  : { data: [{ ...current[params.p_project_id] }] };
              }
              calls.push({ name, params });
              if (missingWrite) return { error: { code: 'PGRST202' } };
              const existing = operations.get(params.p_change_id);
              if (existing) return { data: existing };
              const previous = current[params.p_project_id];
              if (String(previous.revision) !== params.p_expected_revision) return { error: { code: '40001' } };
              const revision = previous.revision + 1;
              operations.set(params.p_change_id, revision);
              current[params.p_project_id] = { currency: params.p_currency, revision };
              if (lostResponse) {
                lostResponse = false;
                return { error: { message: 'Synthetic acknowledgement loss' } };
              }
              return { data: revision };
            }
          }
        });
        await window.controller.setScope(window.scope('A'));
      });

      const panel = page.locator('details');
      await panel.locator('summary').click();
      await panel.getByText('Поточна валюта за замовчуванням: UAH').waitFor();
      const currency = panel.getByLabel('Валюта нових операцій');
      const save = panel.getByRole('button', { name: 'Зберегти валюту об’єкта' });
      await currency.selectOption('PLN');
      await save.click();
      await panel.getByText('Зміни не підтверджено.', { exact: false }).waitFor();
      await save.click();
      await panel.getByText('Поточна валюта за замовчуванням: PLN').waitFor();
      let calls = await page.evaluate(() => window.calls);
      assert.equal(calls.length, 2);
      assert.deepEqual(calls[0], calls[1]);
      assert.deepEqual(calls[0], {
        name: 'sbuild_set_project_currency', params: {
          p_change_id: calls[0].params.p_change_id, p_project_id: 'A', p_currency: 'PLN', p_expected_revision: '0'
        }
      });

      await page.evaluate(() => window.externalChange());
      await currency.selectOption('EUR');
      await save.click();
      await panel.getByText('Валюта змінилася.', { exact: false }).waitFor();
      await panel.getByText('Поточна валюта за замовчуванням: USD').waitFor();
      assert.equal(await currency.inputValue(), 'USD');
      assert.equal((await page.evaluate(() => window.calls))[2].params.p_expected_revision, '1');

      await page.evaluate(() => window.controller.setScope(window.scope('B', 'worker')));
      await panel.getByText('Поточна валюта за замовчуванням: EUR').waitFor();
      assert.equal(await save.isVisible(), false);
      const available = await page.evaluate(() => window.events);
      assert.deepEqual(available.slice(-2), [
        { projectId: 'A', currency: null, revision: null },
        { projectId: 'B', currency: 'EUR', revision: '1' }
      ]);

      await page.evaluate(() => window.controller.setScope(window.scope('missing')));
      await panel.getByText('Налаштування валюти цього об’єкта недоступне.').waitFor();
      assert.equal(await save.isVisible(), false);
      assert.equal(await panel.getByText('Поточна валюта за замовчуванням:', { exact: false }).count(), 0);
      assert.deepEqual((await page.evaluate(() => window.events)).at(-1), {
        projectId: 'missing', currency: null, revision: null
      });

      await page.evaluate(async () => {
        await window.controller.setScope(window.scope('B'));
        window.removeWrite();
      });
      await currency.selectOption('UAH');
      await save.click();
      await panel.getByText('Налаштування валюти цього об’єкта недоступне.').waitFor();
      assert.equal(await save.isVisible(), false);
      calls = await page.evaluate(() => window.calls);
      assert.equal(calls.length, 4);
      await page.evaluate(() => window.controller.setScope(null));
      assert.equal(await panel.isVisible(), false);
      flow.assertClean();
    } finally {
      await flow.context.close();
    }
  } finally {
    await browser.close();
  }
});
