const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('worker period panel clears data across project and account switches', { timeout: 35_000 }, async () => {
  const browser = await launchBrowser();
  const held = new Map(['period', 'project', 'account'].map(key => [key, {
    started: Promise.withResolvers(),
    release: Promise.withResolvers(),
  }]));
  const seen = [];
  const data = (project, worker, date, description) => ({ count: 1, data: [{
    id: 'id', project_id: project, worker_id: worker, work_date: date, description,
    unit: 'м²', quantity: 7.5, status: 'submitted', worker_rate: 8888, client_rate: 9999,
  }] });
  try {
    const flow = await openPage(browser, () => {});
    const { page } = flow;
    await page.clock.setFixedTime(new Date('2025-12-28T22:30:00Z'));
    await page.exposeFunction('syntheticWorkerReports', async (next, filter) => {
      seen.push(filter);
      if (next) {
        const gate = held.get(next);
        gate.started.resolve();
        await gate.release.promise;
        return data(filter.project_id, filter.worker_id, filter.start, 'Прострочені дані ' + next);
      }
      return data(filter.project_id, filter.worker_id, filter.end, 'Чинний звіт ' + filter.project_id);
    });
    await page.route(siteOrigin + '/worker-period-test.html', route => route.fulfill({ contentType: 'text/html', body: `
      <!DOCTYPE html><meta charset="utf-8">
      <select id="language" data-app-language>
        <option value="uk">Українська</option><option value="ru">Русский</option><option value="en">English</option>
      </select>
      <details id="panel" hidden></details>
      <script type="module">
        import { mountAppLanguage } from '/modules/app-language.js';
        import { mountWorkerReportPeriods } from '/modules/worker-report-periods.js';
        mountAppLanguage({ storage: null });
        let user = { id: 'worker-1' };
        let projects = [{ id: 'A', name: 'Перший об’єкт' }, { id: 'B', name: 'Другий об’єкт' }];
        let gate = null;
        window.finishedReads = [];
        const db = { from() {
          const filter = {};
          const builder = {
            eq(key, value) { filter[key] = value; return builder; },
            gte(_, value) { filter.start = value; return builder; },
            lte(_, value) { filter.end = value; return builder; },
            select() { return builder; },
            order() { return builder; },
            limit() { return builder; },
            then(resolve, reject) {
              const tag = gate;
              gate = null;
              window.syntheticWorkerReports(tag, filter).then(response => {
                resolve(response);
                if (tag) window.finishedReads.push(tag);
              }, reject);
            },
          };
          return builder;
        } };
        const journal = mountWorkerReportPeriods({
          db, panel: document.querySelector('#panel'),
          getState: () => ({ user, profile: { role: 'worker', active: true }, projects }),
        });
        window.hold = key => { gate = key; };
        window.changeWorker = () => {
          user = { id: 'worker-2' };
          projects = [{ id: 'C', name: 'Третій об’єкт' }];
          journal.sync();
        };
      </script>` }));
    await page.goto(siteOrigin + '/worker-period-test.html');
    const panel = page.locator('#panel');
    await panel.locator('summary').click();
    const project = panel.locator('[name=project]');
    const load = panel.getByRole('button', { name: 'Показати виробіток' });
    const report = description => panel.getByRole('cell', { name: description, exact: true });
    await project.selectOption('A');
    await load.click();
    await report('Чинний звіт A').waitFor();
    assert.deepEqual(seen[0], { worker_id: 'worker-1', project_id: 'A', start: '2025-12-29', end: '2026-01-04' });
    assert.equal(await panel.locator('ul li').textContent(), '7,5 м²');
    assert.doesNotMatch(await panel.textContent(), /8888|9999/);
    assert.equal(await panel.locator('time').getAttribute('datetime'), '2026-01-04');

    await page.locator('#language').selectOption('ru');
    assert.equal(await page.locator('html').getAttribute('lang'), 'ru');
    assert.equal(await panel.locator('summary').textContent(), 'Выработка за период');
    assert.equal(await panel.locator('select[name=project] option').first().textContent(), 'Выберите объект');
    assert.equal(await panel.locator('[role=status]').textContent(), '29.12.2025 — 04.01.2026. Отчётов: 1');
    assert.equal(await panel.getByRole('cell', { name: 'Отправлено на согласование' }).count(), 1);

    await page.locator('#language').selectOption('en');
    assert.equal(await page.locator('html').getAttribute('lang'), 'en');
    assert.equal(await panel.locator('summary').textContent(), 'Work output by period');
    assert.equal(await panel.locator('ul').getAttribute('aria-label'), 'Totals by unit');
    assert.equal(await panel.locator('ul li').textContent(), '7.5 м²');
    assert.equal(await panel.locator('time').textContent(), '04/01/2026');
    assert.equal(await panel.locator('[role=status]').textContent(), '29/12/2025 – 04/01/2026. Reports: 1');
    assert.equal(await panel.getByRole('columnheader', { name: 'Quantity' }).count(), 1);
    assert.equal(await panel.getByRole('cell', { name: 'Submitted for approval' }).count(), 1);
    assert.equal(await project.locator('option:checked').textContent(), 'Перший об’єкт');
    assert.equal(await report('Чинний звіт A').count(), 1);
    assert.equal(await panel.locator('input[name=week]').inputValue(), '2025-12-29');
    assert.equal(seen.length, 1, 'changing language does not fetch or resubmit a report');
    await page.locator('#language').selectOption('uk');

    await page.evaluate(() => window.hold('period'));
    await load.click();
    await held.get('period').started.promise;
    await panel.locator('[name=mode]').selectOption('custom');
    await panel.locator('[name=start]').fill('2026-01-03');
    await panel.locator('[name=end]').fill('2026-01-03');
    assert.equal(await panel.locator('tbody tr').count(), 0);
    await page.evaluate(() => window.hold('project'));
    await load.click();
    await held.get('project').started.promise;
    await project.selectOption('B');
    await page.evaluate(() => window.hold('account'));
    await load.click();
    await held.get('account').started.promise;
    await page.evaluate(() => window.changeWorker());
    assert.equal(await panel.getAttribute('open'), null);
    await panel.locator('summary').click();
    assert.deepEqual(await project.locator('option').evaluateAll(options => options.map(option => option.value)), ['', 'C']);
    await project.selectOption('C');
    await load.click();
    await report('Чинний звіт C').waitFor();

    for (const gate of held.values()) gate.release.resolve();
    await page.waitForFunction(() => window.finishedReads.length === 3);
    assert.equal(await panel.getByText(/Прострочені дані/).count(), 0);
    assert.equal(await report('Чинний звіт C').count(), 1);
    assert.deepEqual(seen[2], { worker_id: 'worker-1', project_id: 'A', start: '2026-01-03', end: '2026-01-03' });
    assert.deepEqual(seen[3], { worker_id: 'worker-1', project_id: 'B', start: '2026-01-03', end: '2026-01-03' });
    assert.deepEqual(seen[4], { worker_id: 'worker-2', project_id: 'C', start: '2025-12-29', end: '2026-01-04' });
    flow.assertClean();
    await flow.context.close();
  } finally {
    for (const gate of held.values()) gate.release.resolve();
    await browser.close();
  }
});
