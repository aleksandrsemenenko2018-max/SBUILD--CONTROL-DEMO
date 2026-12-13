const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('night work records explicit DST offsets, safely retries, and hides writes from assigned workers', async () => {
  const browser = await launchBrowser();
  try {
    const flow = await openPage(browser);
    try {
      const { page } = flow;
      await page.route(siteOrigin + '/night-fixture.html', route => route.fulfill({
        contentType: 'text/html', body: '<details data-service-night-intervals hidden></details>'
      }));
      await page.goto(siteOrigin + '/night-fixture.html');
      await page.evaluate(async () => {
        const { mountServiceNightIntervals } = await import('/modules/service-night-intervals.js');
        const visits = [
          { id: 'visit-a', project_id: 'A', title: 'Заміна кріплення', scheduled_on: '2026-03-28', status: 'scheduled' },
          { id: 'visit-b', project_id: 'B', title: 'Скасований огляд', scheduled_on: '2026-03-29', status: 'cancelled' }
        ];
        const intervals = [];
        const calls = [];
        const reads = [];
        let responseLost = true;
        window.scope = (projectId, role = 'foreman') => ({
          actor: role + '-id', profile: { active: true, role }, projectId, enabled: true
        });
        window.calls = calls;
        window.reads = reads;
        window.controller = mountServiceNightIntervals({
          panel: document.querySelector('details'),
          sb: {
            from(table) {
              const rows = table === 'sbuild_service_visits' ? visits : intervals;
              return { select: () => ({ eq: (field, key) => ({
                order: () => {
                  reads.push({ table, key });
                  return { data: rows.filter(row => row[field] === key) };
                }
              }) }) };
            },
            async rpc(name, params) {
              calls.push({ name, params });
              if (!intervals.some(row => row.id === params.p_interval_id)) {
                intervals.push({ id: params.p_interval_id, visit_id: params.p_visit_id,
                  local_input_start: params.p_started_at, local_input_end: params.p_ended_at, time_zone: params.p_time_zone });
              }
              if (responseLost) {
                responseLost = false;
                return { error: { message: 'Synthetic lost response' } };
              }
              return { data: params.p_interval_id };
            }
          }
        });
        await window.controller.setScope(window.scope('A'));
      });

      const panel = page.locator('details');
      await panel.locator('summary').click();
      const visit = panel.getByLabel('Виїзд для нічних робіт');
      await visit.locator('option[value="visit-a"]').waitFor({ state: 'attached' });
      await visit.selectOption('visit-a');
      assert.equal(await panel.getByLabel('Часовий пояс').inputValue(), 'Europe/Kyiv');
      assert.equal(await panel.getByLabel('Зміщення на початку').inputValue(), '');
      assert.equal(await panel.getByLabel('Зміщення наприкінці').inputValue(), '');
      await panel.getByLabel('Дата початку').fill('2026-03-28');
      await panel.getByLabel('Час початку').fill('23:15');
      await panel.getByLabel('Зміщення на початку').fill('+02:00');
      await panel.getByLabel('Дата завершення').fill('2026-03-30');
      await panel.getByLabel('Час завершення').fill('04:15');
      await panel.getByLabel('Зміщення наприкінці').fill('+03:00');
      const submit = panel.getByRole('button', { name: 'Записати нічний інтервал' });
      await submit.click();
      await panel.getByText('Вкажіть дві сусідні дати', { exact: false }).waitFor();
      assert.equal(await page.evaluate(() => window.calls.length), 0);

      await panel.getByLabel('Дата завершення').fill('2026-03-29');
      await submit.click();
      await panel.getByText('Збереження не підтверджено', { exact: false }).waitFor();
      await submit.click();
      const recorded = '2026-03-28 23:15+02:00 — 2026-03-29 04:15+03:00 · Europe/Kyiv';
      await panel.getByText(recorded).waitFor();
      const calls = await page.evaluate(() => window.calls);
      assert.equal(calls.length, 2);
      assert.deepEqual(calls[0], calls[1]);
      assert.deepEqual(calls[0], {
        name: 'sbuild_record_service_night_interval',
        params: {
          p_interval_id: calls[0].params.p_interval_id, p_visit_id: 'visit-a',
          p_started_at: '2026-03-28T23:15+02:00', p_ended_at: '2026-03-29T04:15+03:00', p_time_zone: 'Europe/Kyiv'
        }
      });

      await page.evaluate(() => window.controller.setScope(window.scope('A', 'worker')));
      await visit.selectOption('visit-a');
      await panel.getByText(recorded).waitFor();
      assert.equal(await submit.isVisible(), false);
      await page.evaluate(() => window.controller.setScope(window.scope('B')));
      assert.equal(await panel.getByText(recorded).count(), 0);
      await visit.selectOption('visit-b');
      await panel.getByText('Для цього виїзду нічних робіт ще немає.').waitFor();
      assert.equal(await submit.isVisible(), false);
      assert.ok((await page.evaluate(() => window.reads)).some(row => row.key === 'B'));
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
