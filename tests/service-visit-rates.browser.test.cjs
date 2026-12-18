const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('owner retries rates and quotes and prepares completed visit amounts once', async () => {
  const browser = await launchBrowser();
  try {
    const flow = await openPage(browser);
    try {
      const { page } = flow;
      await page.route(siteOrigin + '/rates-fixture.html', route => route.fulfill({
        contentType: 'text/html', body: '<details data-service-visit-rates hidden></details>'
      }));
      await page.goto(siteOrigin + '/rates-fixture.html');
      await page.evaluate(async () => {
        const { mountServiceVisitRates } = await import('/modules/service-visit-rates.js');
        const rows = {
          sbuild_service_rate_versions: [],
          sbuild_service_visits: [
            { id: 'visit-a', project_id: 'A', status: 'scheduled', title: 'Перевірка', scheduled_on: '2027-01-10' },
            { id: 'visit-b', project_id: 'B', status: 'cancelled', title: 'Інший виїзд', scheduled_on: '2027-01-11' }
          ],
          sbuild_service_visit_quotes: [],
          sbuild_service_visit_quote_acceptances: [],
          sbuild_service_visit_recognition: []
        };
        const calls = [];
        let rateLost = true;
        let quoteLost = true;
        let prepareLost = true;
        window.setVisitStatus = (id, status) => { rows.sbuild_service_visits.find(item => item.id === id).status = status; };
        window.setCancelledQuote = () => {
          rows.sbuild_service_visit_quotes.push({
            id: 'cancelled-quote', visit_id: 'visit-b', currency: 'PLN', worker_minor: '25000', client_minor: '40000',
            revision: 1
          });
          rows.sbuild_service_visit_quote_acceptances.push({ visit_id: 'visit-b', quote_id: 'cancelled-quote' });
        };
        window.preparedSources = rows.sbuild_service_visit_recognition;
        window.scope = projectId => ({ actor: 'owner-id', profile: { active: true, role: 'owner' }, projectId, enabled: true });
        window.calls = calls;
        window.controller = mountServiceVisitRates({
          panel: document.querySelector('details'),
          sb: {
            from(table) {
              return {
                select() { return this; },
                eq(field, key) {
                  const result = { data: rows[table].filter(item => item[field] === key).slice().reverse() };
                  return {
                    order: () => result,
                    then: resolve => Promise.resolve(result).then(resolve)
                  };
                }
              };
            },
            async rpc(name, params) {
              calls.push({ name, params });
              if (name === 'sbuild_record_service_rate_version') {
                if (!rows.sbuild_service_rate_versions.some(item => item.id === params.p_rate_version_id)) {
                  rows.sbuild_service_rate_versions.push({
                    id: params.p_rate_version_id, project_id: params.p_project_id, currency: params.p_currency,
                    worker_minor: params.p_worker_minor, client_minor: params.p_client_minor, version: 1
                  });
                }
                if (rateLost) {
                  rateLost = false;
                  return { error: new Error('Synthetic lost rate response') };
                }
              }
              if (name === 'sbuild_quote_service_visit') {
                if (!rows.sbuild_service_visit_quotes.some(item => item.id === params.p_quote_id)) {
                  const rate = rows.sbuild_service_rate_versions.find(item => item.id === params.p_rate_version_id);
                  rows.sbuild_service_visit_quotes.push({
                    id: params.p_quote_id, visit_id: params.p_visit_id, currency: rate.currency,
                    worker_minor: params.p_worker_minor ?? rate.worker_minor,
                    client_minor: params.p_client_minor ?? rate.client_minor,
                    note: params.p_note, revision: 1
                  });
                }
                if (quoteLost) {
                  quoteLost = false;
                  return { error: new Error('Synthetic lost quote response') };
                }
              }
              if (name === 'sbuild_accept_service_visit_quote') {
                rows.sbuild_service_visit_quote_acceptances.push({ visit_id: params.p_visit_id, quote_id: params.p_quote_id });
              }
              if (name === 'sbuild_prepare_service_visit_recognition') {
                const visit = rows.sbuild_service_visits.find(item => item.id === params.p_visit_id);
                const acceptance = rows.sbuild_service_visit_quote_acceptances.find(item => item.visit_id === visit.id);
                if (visit.status !== 'completed' || !acceptance) throw Error('Invalid preparation was requested');
                const quote = rows.sbuild_service_visit_quotes.find(item => item.id === acceptance.quote_id);
                if (!rows.sbuild_service_visit_recognition.some(item => item.visit_id === visit.id)) {
                  const { currency, worker_minor, client_minor } = quote;
                  rows.sbuild_service_visit_recognition.push({
                    visit_id: visit.id, quote_id: quote.id, currency, worker_minor, client_minor
                  });
                }
                if (prepareLost) {
                  prepareLost = false;
                  return { error: new Error('Synthetic lost preparation response') };
                }
                return { data: params.p_visit_id };
              }
              return { data: true };
            }
          }
        });
        await window.controller.setScope(window.scope('A'));
      });

      const panel = page.locator('details');
      await panel.locator('summary').click();
      await panel.getByLabel('Виїзд для кошторису').locator('option[value="visit-a"]').waitFor({ state: 'attached' });
      await panel.getByLabel('Валюта тарифу').selectOption('PLN');
      await panel.getByLabel('Сума працівнику', { exact: true }).fill('275,361');
      await panel.getByLabel('Сума клієнту', { exact: true }).fill('451.07');
      await panel.getByRole('button', { name: 'Зберегти версію тарифу' }).click();
      await panel.getByText('Вкажіть валюту та суми', { exact: false }).waitFor();
      await panel.getByLabel('Сума працівнику', { exact: true }).fill('275,36');
      await panel.getByRole('button', { name: 'Зберегти версію тарифу' }).click();
      await panel.getByText('Зміни не підтверджено.', { exact: false }).waitFor();
      await page.evaluate(async () => {
        window.controller.suspend();
        await window.controller.setScope(window.scope('B'));
        window.controller.suspend();
        await window.controller.setScope(window.scope('A'));
      });
      await panel.locator('summary').click();
      await panel.getByLabel('Валюта тарифу').selectOption('PLN');
      await panel.getByLabel('Сума працівнику', { exact: true }).fill('275,36');
      await panel.getByLabel('Сума клієнту', { exact: true }).fill('451.07');
      await panel.getByRole('button', { name: 'Зберегти версію тарифу' }).click();
      await panel.getByText('Версію тарифу збережено.').waitFor();

      await panel.getByLabel('Виїзд для кошторису').selectOption('visit-a');
      await panel.getByLabel('Версія тарифу').selectOption({ index: 1 });
      await panel.getByLabel('Індивідуальна сума працівнику').fill('0,00');
      await panel.getByRole('button', { name: 'Зберегти кошторис виїзду' }).click();
      await panel.getByText('Вкажіть причину коригування.').waitFor();
      await panel.getByLabel('Причина коригування').fill('<img src="unsafe"> Перевірено');
      await panel.getByRole('button', { name: 'Зберегти кошторис виїзду' }).click();
      await panel.getByText('Зміни не підтверджено.', { exact: false }).waitFor();
      await panel.getByRole('button', { name: 'Зберегти кошторис виїзду' }).click();
      await panel.getByText('Працівник 0,00 PLN · Клієнт 451,07 PLN', { exact: false }).waitFor();
      await panel.getByText('<img src="unsafe"> Перевірено', { exact: false }).waitFor();
      assert.equal(await panel.locator('img').count(), 0);
      await panel.getByRole('button', { name: 'Погодити останній кошторис' }).click();
      await panel.locator('[data-service-quotes]').getByText('Погоджено', { exact: false }).waitFor();
      assert.equal(await panel.getByRole('button', { name: 'Зберегти кошторис виїзду' }).isVisible(), false);

      const prepare = panel.getByRole('button', { name: 'Підготувати суми до обліку' });
      assert.equal(await prepare.count(), 0);
      const calls = await page.evaluate(() => window.calls);
      assert.equal(calls.length, 5);
      assert.deepEqual(calls[0], calls[1]);
      assert.deepEqual(calls[2], calls[3]);
      assert.equal(calls[0].params.p_worker_minor, '27536');
      assert.equal(calls[0].params.p_client_minor, '45107');
      assert.equal(calls[2].params.p_worker_minor, '0');
      assert.equal(calls[2].params.p_client_minor, null);
      assert.equal(calls[4].params.p_quote_id, calls[2].params.p_quote_id);

      await page.evaluate(async () => {
        window.setVisitStatus('visit-a', 'completed');
        await window.controller.refresh();
      });
      await prepare.click();
      await panel.getByText('Зміни не підтверджено.', { exact: false }).waitFor();
      await prepare.click();
      await panel.getByText('Підготовлено до обліку · Працівник 0,00 PLN · Клієнт 451,07 PLN').waitFor();
      assert.equal(await prepare.count(), 0);
      const outcome = await page.evaluate(() => ({ writes: window.calls.slice(5), sources: window.preparedSources }));
      assert.deepEqual(outcome.writes, Array.from({ length: 2 }, () => ({
        name: 'sbuild_prepare_service_visit_recognition', params: { p_visit_id: 'visit-a' }
      })));
      assert.deepEqual(outcome.sources, [{
        visit_id: 'visit-a', quote_id: calls[4].params.p_quote_id, currency: 'PLN', worker_minor: '0', client_minor: '45107'
      }]);

      await page.evaluate(async () => {
        window.setCancelledQuote();
        await window.controller.setScope(window.scope('B'));
      });
      assert.equal(await panel.getByText('451,07 PLN', { exact: false }).count(), 0);
      await panel.getByLabel('Виїзд для кошторису').selectOption('visit-b');
      await panel.locator('[data-service-quotes]').getByText('Погоджено', { exact: false }).waitFor();
      assert.equal(await prepare.count(), 0);
      assert.equal(await page.evaluate(() => window.calls.length), 7);
      assert.equal(await panel.getByRole('button', { name: 'Зберегти кошторис виїзду' }).isVisible(), false);
      await page.evaluate(() => window.controller.setScope({
        ...window.scope('B'), profile: { active: true, role: 'foreman' }
      }));
      assert.equal(await panel.isVisible(), false);
      flow.assertClean();
    } finally {
      await flow.context.close();
    }
  } finally {
    await browser.close();
  }
});
