const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('volume correction keeps approved report unchanged and retries the same separate record', async () => {
  const browser = await launchBrowser();
  try {
    const flow = await openPage(browser, () => undefined);
    try {
      const { page } = flow;
      await page.route(siteOrigin + '/qa-volume.html', route =>
        route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Volume correction fixture</title>' }));
      await page.goto(siteOrigin + '/qa-volume.html');
      await page.evaluate(async () => {
        const { mountReportQuantityCorrections } = await import('/modules/work-report-description-corrections.js');
        document.body.replaceChildren();
        const row = document.createElement('article');
        const original = document.createElement('p');
        original.textContent = 'Погоджений звіт: 1,235 м²';
        row.append(original);
        document.body.append(row);
        let saved;
        window.retryFields = [];
        const query = {
          select() { return this; }, eq() { return this; }, order() { return this; },
          limit() { return { data: saved ? [saved] : [] }; },
        };
        const db = {
          from(name) {
            if (name !== 'sbuild_work_report_quantity_correction_history') throw new Error(name);
            return query;
          },
          rpc(name, fields) {
            if (name !== 'sbuild_propose_work_report_quantity_correction') throw new Error(name);
            window.retryFields.push(fields);
            if (window.retryFields.length === 1) return { error: new Error('Lost response') };
            saved = { id: fields.p_id, original_quantity: '1.235', replacement_quantity: fields.p_replacement_quantity,
              source_unit: 'м²', status: 'proposed', reason: fields.p_reason, proposed_by: 'author' };
            return { data: fields.p_id };
          },
        };
        mountReportQuantityCorrections(db, row, { id: 'fixture-report', project_id: 'fixture-project' },
          { author: true, actor: 'author', owner: false, current: () => row.isConnected });
      });
      await page.getByText('Виправлення обсягу', { exact: true }).click();
      await page.getByLabel('Виправлений обсяг роботи').fill('0,125');
      await page.getByLabel('Причина виправлення').fill('Уточнено вимір');
      const submit = page.getByRole('button', { name: 'Подати виправлення обсягу' });
      await submit.click();
      await page.getByText('Не вдалося підтвердити запис. Повторіть спробу.').waitFor();
      await submit.click();
      await page.getByText('Запропонований обсяг: 0.125 м²', { exact: true }).waitFor();
      await page.getByText('Погоджений звіт: 1,235 м²', { exact: true }).waitFor();
      const fields = await page.evaluate(() => window.retryFields);
      assert.equal(fields.length, 2);
      assert.deepEqual(fields[0], fields[1]);
      assert.equal(fields[0].p_replacement_quantity, '0.125');
      assert.equal(fields[0].p_report_id, 'fixture-report');
    } finally {
      await flow.context.close();
    }
  } finally {
    await browser.close();
  }
});
