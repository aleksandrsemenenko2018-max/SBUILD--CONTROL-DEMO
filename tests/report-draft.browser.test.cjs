const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('a worker restores a draft without requesting zones, recovering rates or posting it', async () => {
  const browser = await launchBrowser();
  const actor = { id: '10000000-0000-4000-8000-000000000001', aud: 'authenticated' };
  const projects = [
    { id: '10000000-0000-4000-8000-000000000002', name: 'Об’єкт А' },
    { id: '10000000-0000-4000-8000-000000000003', name: 'Об’єкт Б' },
  ];
  let unavailable = false;
  let restoreZoneRequests = 0;
  const flow = await openPage(browser, ({ method, pathname }) => {
    if (method === 'GET' && pathname.endsWith('/sbuild_zones') && unavailable) {
      restoreZoneRequests++;
      return { abort: 'internetdisconnected' };
    }
    if (method === 'POST' && pathname === '/auth/v1/token') return { json: {
      access_token: 'synthetic', refresh_token: 'synthetic', expires_in: 3600, user: actor,
    } };
    if (method === 'GET' && pathname === '/auth/v1/user') return { json: actor };
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
      if (pathname.endsWith('/sbuild_profiles')) return { json: [{ full_name: 'QA', role: 'worker', active: true }] };
      if (pathname.endsWith('/sbuild_projects')) return { json: projects };
      return { json: [] };
    }
  });
  try {
    const { page } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill('qa@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('nav [data-tab=reports]').click();
    await page.getByText('＋ Новий звіт', { exact: true }).click();
    const form = page.locator('#reportForm');
    const project = form.locator('#reportProject');
    await project.selectOption(projects[0].id);
    await form.locator('[name=description]').fill('Штукатурка кімнати');
    await form.locator('[name=worker_rate]').fill('111');
    await form.locator('[name=quantity]').fill('12.5');
    await form.locator('#addMeasure').click();
    await form.locator('[name=unit]').last().selectOption('шт');
    await form.locator('[name=quantity]').last().fill('2');
    await form.locator('#reportDraftSave').click();
    await form.getByRole('status').getByText(/збережено/).waitFor();

    const initialized = page.waitForResponse(response => {
      const url = new URL(response.url());
      return url.pathname.endsWith('/sbuild_work_reports') && !url.searchParams.has('project_id');
    });
    await page.reload();
    await initialized;
    await page.locator('nav [data-tab=reports]').click();
    await page.getByText('＋ Новий звіт', { exact: true }).click();
    const projectZonesReady = projectId => page.waitForResponse(response => {
      const url = new URL(response.url());
      return url.pathname.endsWith('/sbuild_zones') && url.searchParams.get('project_id') === 'eq.' + projectId;
    });
    await Promise.all([projectZonesReady(projects[1].id), project.selectOption(projects[1].id)]);
    assert.equal(await form.locator('#reportDraftRestore').isVisible(), false);
    await Promise.all([
      page.waitForResponse(response => {
        const url = new URL(response.url());
        return url.pathname.endsWith('/sbuild_zones') && url.searchParams.get('project_id') === 'eq.' + projects[0].id;
      }),
      project.selectOption(projects[0].id),
    ]);
    unavailable = true;
    await form.locator('#reportDraftRestore').click();
    await form.getByRole('status').getByText(/відновлено/).waitFor();
    assert.equal(await form.locator('[name=description]').inputValue(), 'Штукатурка кімнати');
    assert.equal(await form.locator('[name=worker_rate]').inputValue(), '');
    assert.equal(await form.locator('[name=quantity]').first().inputValue(), '12.5');
    assert.equal(await form.locator('[name=quantity]').last().inputValue(), '2');
    assert.equal(await form.locator('[name=unit]').last().inputValue(), 'шт');
    assert.equal(restoreZoneRequests, 0);
    assert.ok(!flow.seen.some(request => request.method === 'POST' && request.pathname.endsWith('/sbuild_work_reports')));
    await form.locator('#reportDraftDelete').click();
    assert.equal(await form.locator('#reportDraftRestore').isVisible(), false);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('late zone loads and report completion cannot overwrite another project draft', async () => {
  const browser = await launchBrowser();
  const actor = { id: '20000000-0000-4000-8000-000000000001', aud: 'authenticated' };
  const first = { id: '20000000-0000-4000-8000-000000000002', name: 'Проєкт А' };
  const second = { id: '20000000-0000-4000-8000-000000000003', name: 'Проєкт Б' };
  const firstZone = { id: '20000000-0000-4000-8000-000000000004', name: 'Кімната А' };
  const secondZone = { id: '20000000-0000-4000-8000-000000000005', name: 'Кімната Б' };
  let releaseZones, releaseSubmission, didRequestZones, didSubmit;
  const pendingZones = new Promise(resolve => { releaseZones = resolve; });
  const pendingSubmission = new Promise(resolve => { releaseSubmission = resolve; });
  const zoneRequest = new Promise(resolve => { didRequestZones = resolve; });
  const reportRequest = new Promise(resolve => { didSubmit = resolve; });
  const posted = [];
  let holdFirstZones = true;
  const flow = await openPage(browser, async ({ method, pathname, searchParams, body }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') return { json: {
      access_token: 'synthetic', refresh_token: 'synthetic', expires_in: 3600, user: actor,
    } };
    if (method === 'POST' && pathname.endsWith('/sbuild_work_reports')) {
      posted.push(body);
      didSubmit();
      await pendingSubmission;
      return { status: 201, json: [] };
    }
    if (method === 'GET' && pathname === '/auth/v1/user') return { json: actor };
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
      if (pathname.endsWith('/sbuild_profiles')) return { json: [{ full_name: 'QA', role: 'worker', active: true }] };
      if (pathname.endsWith('/sbuild_projects')) return { json: [first, second] };
      if (pathname.endsWith('/sbuild_zones') && searchParams.get('project_id') === 'eq.' + first.id) {
        if (holdFirstZones) {
          holdFirstZones = false;
          didRequestZones();
          await pendingZones;
        }
        return { json: [firstZone] };
      }
      if (pathname.endsWith('/sbuild_zones') && searchParams.get('project_id') === 'eq.' + second.id) {
        return { json: [secondZone] };
      }
      return { json: [] };
    }
  });
  try {
    const { page } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill('qa@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('nav [data-tab=reports]').click();
    await page.getByText('＋ Новий звіт', { exact: true }).click();
    const form = page.locator('#reportForm');
    const project = form.locator('#reportProject');
    const zone = form.locator('#reportZone');
    const description = form.locator('[name=description]');
    const quantity = form.locator('[name=quantity]');
    const saved = form.locator('#reportDraftSave');
    const restore = form.locator('#reportDraftRestore');

    await project.selectOption(first.id);
    await zoneRequest;
    await project.selectOption(second.id);
    await zone.locator('option').filter({ hasText: secondZone.name }).waitFor({ state: 'attached' });
    const oldZones = page.waitForResponse(response => response.url().includes('/sbuild_zones?') &&
      new URL(response.url()).searchParams.get('project_id') === 'eq.' + first.id);
    releaseZones();
    await (await oldZones).finished();
    assert.deepEqual(await zone.locator('option').allTextContents(), ['Без зони', secondZone.name]);

    await project.selectOption(first.id);
    await zone.selectOption(firstZone.id);
    await description.fill('Перший звіт');
    await quantity.fill('2');
    await saved.click();
    await form.getByRole('button', { name: 'Надіслати звіт на погодження' }).click();
    await reportRequest;

    await project.selectOption(second.id);
    assert.equal(await description.inputValue(), '');
    await project.selectOption(first.id);
    await description.fill('Нова чернетка для проєкту А');
    await quantity.fill('3');
    await saved.click();
    await project.selectOption(second.id);
    await zone.selectOption(secondZone.id);
    await description.fill('Чернетка для проєкту Б');
    await quantity.fill('4');
    await saved.click();

    const reloaded = page.waitForResponse(response => response.request().method() === 'GET' &&
      new URL(response.url()).pathname.endsWith('/sbuild_work_reports'));
    releaseSubmission();
    await reloaded;
    assert.equal(await description.inputValue(), 'Чернетка для проєкту Б');
    assert.equal(await quantity.inputValue(), '4');
    assert.equal(await project.inputValue(), second.id);
    assert.equal(await zone.inputValue(), secondZone.id);
    assert.equal(posted.length, 1);
    assert.equal(posted[0][0].project_id, first.id);
    await project.selectOption(first.id);
    await restore.click();
    await form.getByRole('status').getByText(/відновлено/).waitFor();
    assert.equal(await description.inputValue(), 'Нова чернетка для проєкту А');
    assert.equal(await quantity.inputValue(), '3');
    flow.assertClean();
  } finally {
    releaseZones();
    releaseSubmission();
    await flow.context.close();
    await browser.close();
  }
});

test('a saved zone can load later without blocking draft recovery or allowing an unconfirmed report', async () => {
  const browser = await launchBrowser();
  const actor = { id: '30000000-0000-4000-8000-000000000001', aud: 'authenticated' };
  const project = { id: '30000000-0000-4000-8000-000000000002', name: 'Тестовий об’єкт' };
  const savedZone = { id: '30000000-0000-4000-8000-000000000003', name: 'Тестова кімната' };
  const draftKey = 'sbuild:report-draft:v1:' + actor.id + ':' + project.id;
  const posted = [];
  let holdZoneLoad = false;
  let releaseZones;
  let markZoneLoad;
  const zoneRequest = new Promise(resolve => { markZoneLoad = resolve; });
  const waitedZones = new Promise(resolve => { releaseZones = resolve; });
  const flow = await openPage(browser, async ({ method, pathname, body }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') return { json: {
      access_token: 'synthetic', refresh_token: 'synthetic', expires_in: 3600, user: actor,
    } };
    if (method === 'POST' && pathname.endsWith('/sbuild_work_reports')) {
      posted.push(body);
      return { status: 201, json: [] };
    }
    if (method === 'GET' && pathname === '/auth/v1/user') return { json: actor };
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
      if (pathname.endsWith('/sbuild_profiles')) return { json: [{ full_name: 'QA', role: 'worker', active: true }] };
      if (pathname.endsWith('/sbuild_projects')) return { json: [project] };
      if (pathname.endsWith('/sbuild_zones') && holdZoneLoad) {
        markZoneLoad();
        await waitedZones;
        return { json: [savedZone] };
      }
      return { json: [] };
    }
  });
  try {
    await flow.context.addInitScript(({ key, zone }) => sessionStorage.setItem(key, JSON.stringify({
      description: 'Збережений текст', zone, measures: [{ unit: 'м²', quantity: '5' }],
    })), { key: draftKey, zone: savedZone.id });
    const { page } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill('qa@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('nav [data-tab=reports]').click();
    await page.getByText('＋ Новий звіт', { exact: true }).click();
    const form = page.locator('#reportForm');
    const description = form.locator('[name=description]');
    const quantity = form.locator('[name=quantity]');
    const submit = form.getByRole('button', { name: 'Надіслати звіт на погодження' });
    const draftStatus = form.locator('#reportDraftStatus');
    const zone = form.locator('#reportZone');

    await form.locator('#reportDraftRestore').waitFor();
    holdZoneLoad = true;
    await form.locator('#reportDraftRestore').click();
    await zoneRequest;
    assert.equal(await description.inputValue(), 'Збережений текст');
    assert.equal(await quantity.inputValue(), '5');
    assert.equal(await zone.inputValue(), '');
    await description.fill('Уточнений текст без мережі');
    await quantity.fill('8');
    await form.locator('#reportDraftSave').click();
    assert.equal(await page.evaluate(key => JSON.parse(sessionStorage.getItem(key)).zone, draftKey), savedZone.id);
    await submit.click();
    await draftStatus.getByText(/ще не підтверджено/).waitFor();
    assert.equal(posted.length, 0);

    releaseZones();
    await draftStatus.getByText(/Зону чернетки підтверджено/).waitFor();
    assert.equal(await zone.inputValue(), savedZone.id);
    assert.equal(await description.inputValue(), 'Уточнений текст без мережі');
    assert.equal(await quantity.inputValue(), '8');
    await Promise.all([
      page.waitForResponse(response => response.request().method() === 'POST' &&
        new URL(response.url()).pathname.endsWith('/sbuild_work_reports')),
      submit.click(),
    ]);
    assert.equal(posted.length, 1);
    assert.equal(posted[0][0].zone_id, savedZone.id);
    assert.equal(posted[0][0].description, 'Уточнений текст без мережі');
    assert.equal(posted[0][0].quantity, 8);
    flow.assertClean();
  } finally {
    releaseZones();
    await flow.context.close();
    await browser.close();
  }
});

test('worker chooses a room and restores all five measurement units before submission', async () => {
  const browser = await launchBrowser();
  const user = { id: '30000000-0000-4000-8000-000000000001', aud: 'authenticated' };
  const project = { id: '30000000-0000-4000-8000-000000000002', name: 'Об’єкт вимірювань' };
  const floor = { id: '30000000-0000-4000-8000-000000000003', name: 'Поверх 1', parent_id: null };
  const first = { id: '30000000-0000-4000-8000-000000000004', name: 'Перша кімната', parent_id: floor.id };
  const chosen = { id: '30000000-0000-4000-8000-000000000005', name: 'Друга кімната', parent_id: floor.id };
  const units = ['м²', 'м.п.', 'м³', 'шт', 'комплект'];
  const submissions = [];
  const flow = await openPage(browser, ({ method, pathname, searchParams, body }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') return { json: {
      access_token: 'synthetic', refresh_token: 'synthetic', expires_in: 3600, user,
    } };
    if (method === 'POST' && pathname.endsWith('/sbuild_work_reports')) {
      submissions.push(body);
      return { status: 201, json: [] };
    }
    if (pathname === '/auth/v1/user') return { json: user };
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
      if (pathname.endsWith('/sbuild_profiles')) return { json: [{ full_name: 'QA', role: 'worker', active: true }] };
      if (pathname.endsWith('/sbuild_projects')) return { json: [project] };
      if (pathname.endsWith('/sbuild_zones') && searchParams.get('project_id') === 'eq.' + project.id) {
        return { json: [floor, first, chosen] };
      }
      return { json: [] };
    }
  });

  try {
    const { page } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill('measurements@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('nav [data-tab=reports]').click();
    await page.getByText('＋ Новий звіт', { exact: true }).click();
    const form = page.locator('#reportForm');
    const zone = form.locator('#reportZone');
    await zone.selectOption({ label: 'Поверх 1 / Друга кімната' });
    await form.locator('[name=description]').fill('Синтетична робота');
    for (const [index, unit] of units.entries()) {
      if (index) await form.locator('#addMeasure').click();
      await form.locator('[name=unit]').nth(index).selectOption(unit);
      await form.locator('[name=quantity]').nth(index).fill(String(index + 1));
    }
    await form.locator('#reportDraftSave').click();
    await form.locator('[name=description]').fill('Змінений текст');
    await zone.selectOption(first.id);
    await form.locator('#reportDraftRestore').click();
    await page.waitForFunction(() => document.querySelector('#reportZone').value ===
      '30000000-0000-4000-8000-000000000005');
    assert.deepEqual(await form.locator('[name=unit]').evaluateAll(fields => fields.map(input => input.value)), units);
    await form.getByRole('button', { name: 'Надіслати звіт на погодження' }).click();
    await page.locator('#status').getByText('Подано 5 обсяги робіт на погодження').waitFor();
    assert.equal(submissions.length, 1);
    assert.deepEqual(submissions[0].map(row => [row.worker_id, row.project_id, row.zone_id, row.unit, row.quantity]),
      units.map((unit, index) => [user.id, project.id, chosen.id, unit, index + 1]));
    flow.assertClean();
  } finally {
    await browser.close();
  }
});

test('replays the same report after a lost acknowledgement and reload only in the selected project', async () => {
  const browser = await launchBrowser();
  const actor = { id: '10000000-0000-4000-8000-000000000601', aud: 'authenticated' };
  const reportId = '10000000-0000-4000-8000-000000000602';
  const projects = [
    { id: '10000000-0000-4000-8000-000000000603', name: 'Об’єкт із чернеткою' },
    { id: '10000000-0000-4000-8000-000000000604', name: 'Інший об’єкт' }
  ];
  let visibleProjects = projects;
  const requests = [];
  const saved = new Map();
  try {
    const flow = await openPage(browser, ({ method, pathname, body, searchParams }) => {
      if (pathname === '/auth/v1/token' && method === 'POST') return { json: {
        access_token: 'synthetic', refresh_token: 'synthetic', expires_in: 3600, user: actor,
      } };
      if (pathname === '/auth/v1/user' && method === 'GET') return { json: actor };
      if (pathname === '/rest/v1/rpc/sbuild_work_report_submission_version' && method === 'GET') return { json: 1 };
      if (pathname === '/rest/v1/rpc/sbuild_submit_work_reports_once' && method === 'POST') {
        requests.push(body);
        if (!saved.has(body.p_submission_id)) {
          saved.set(body.p_submission_id, body.p_measures.map((_, index) =>
            reportId.slice(0, -6) + String(602000 + saved.size * 50 + index)));
        }
        if (requests.length === 1) return { abort: 'failed' };
        return { json: saved.get(body.p_submission_id) };
      }
      if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
        if (pathname.endsWith('/sbuild_profiles')) return { json: [{ full_name: 'QA', role: 'worker', active: true }] };
        if (pathname.endsWith('/sbuild_projects')) {
          const cursor = searchParams.get('id');
          return { json: cursor?.startsWith('gt.') ? visibleProjects.filter(item => item.id > cursor.slice(3)) : visibleProjects };
        }
        return { json: [] };
      }
    });
    try {
      const { page } = flow;
      await page.clock.setFixedTime(new Date('2026-05-01T23:59:00Z'));
      await page.goto(siteOrigin + '/app.html');
      await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
      await page.locator('#email').fill('once@example.invalid');
      await page.locator('#password').fill('mock-password');
      await page.locator('#login button').first().click();
      await page.locator('nav [data-tab=reports]').click();
      await page.getByText('＋ Новий звіт', { exact: true }).click();
      const form = page.locator('#reportForm');
      const project = form.locator('#reportProject');
      await project.selectOption(projects[0].id);
      await form.locator('[name=description]').fill('Синтетична робота');
      await form.locator('[name=quantity]').fill('12.5');
      await form.locator('#reportDraftSave').click();
      await form.locator('#reportSubmit').click();
      await form.locator('#reportSubmissionStatus').filter({ hasText: 'Підтвердження не отримано' }).waitFor();
      assert.equal(requests[0].p_work_date, '2026-05-01');
      assert.equal(await form.locator('#reportSubmit').isDisabled(), true);

      await page.clock.setFixedTime(new Date('2026-05-02T00:01:00Z'));
      await page.reload();
      await page.locator('nav [data-tab=reports]').click();
      await page.getByText('＋ Новий звіт', { exact: true }).click();
      await project.selectOption(projects[1].id);
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      assert.equal(await form.locator('#reportRetry').isVisible(), false);
      assert.equal(requests.length, 1);

      await project.selectOption(projects[0].id);
      await form.locator('#reportRetry').waitFor();
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await form.locator('#reportSubmissionStatus').filter({ hasText: 'Звіт підтверджено сервером.' }).waitFor();
      assert.equal(await form.locator('#reportRetry').isVisible(), false);
      assert.equal(await form.locator('#reportDraftRestore').isVisible(), false);
      assert.equal(saved.size, 1);
      assert.deepEqual(requests, [requests[0], requests[0]]);

      await form.locator('[name=description]').fill('Робота без мережі');
      for (let index = 0; index < 35; index++) {
        if (index) await form.locator('#addMeasure').click();
        await form.locator('[name=measureDescription]').last().fill('Операція ' + (index + 1));
        await form.locator('[name=quantity]').last().fill(String(index + 1));
      }
      await form.locator('#reportDraftSave').click();
      await project.selectOption(projects[1].id);
      await project.selectOption(projects[0].id);
      await form.locator('#reportDraftRestore').click();
      assert.equal(await form.locator('[name=measureDescription]').count(), 35);
      assert.equal(await form.locator('[name=measureDescription]').last().inputValue(), 'Операція 35');
      await flow.context.setOffline(true);
      await form.locator('#reportSubmit').click();
      await form.locator('#reportSubmissionStatus').filter({ hasText: 'Звіт збережено в цій вкладці.' }).waitFor();
      assert.equal(requests.length, 2);
      await flow.context.setOffline(false);
      await form.locator('#reportSubmissionStatus').filter({ hasText: 'Звіт підтверджено сервером.' }).waitFor();
      assert.equal(requests.length, 3);
      assert.equal(saved.size, 2);
      assert.equal(requests[2].p_measures.length, 35);
      assert.deepEqual(requests[2].p_measures.map(row => row.description),
        Array.from({ length: 35 }, (_, index) => 'Операція ' + (index + 1)));
      const periods = page.locator('#workerReportPeriods');
      await periods.locator('summary').click();
      await periods.getByLabel('Об’єкт', { exact: true }).selectOption(projects[0].id);
      await periods.getByRole('button', { name: 'Показати виробіток' }).click();
      await periods.getByText(/За цей період звітів немає/).waitFor();
      assert.ok(!flow.seen.some(request => request.method === 'POST' && request.pathname.endsWith('/sbuild_work_reports')));
      await page.getByText('＋ Новий звіт', { exact: true }).click();
      await project.selectOption(projects[1].id);
      await form.locator('[name=description]').fill('Чернетка на дозволеному об’єкті');
      await form.locator('#reportDraftSave').click();
      visibleProjects = [projects[1]];
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await project.locator('option[value="' + projects[0].id + '"]').waitFor({ state: 'detached' });
      assert.equal(await project.inputValue(), projects[1].id);
      assert.equal(await form.locator('[name=description]').inputValue(), 'Чернетка на дозволеному об’єкті');
      assert.equal(requests.length, 3);
      flow.assertClean();
    } finally {
      await flow.context.close();
    }
  } finally {
    await browser.close();
  }
});

test('reconnect in a hidden tab repeats the pending report on return after access verification', async () => {
  const browser = await launchBrowser();
  const actor = { id: '10000000-0000-4000-8000-000000000701', aud: 'authenticated' };
  const project = { id: '10000000-0000-4000-8000-000000000702', name: 'Об’єкт для відновлення' };
  const reportId = '10000000-0000-4000-8000-000000000703';
  const requests = [];
  let verified = false;
  const flow = await openPage(browser, ({ method, pathname, body, searchParams }) => {
    if (pathname === '/auth/v1/token' && method === 'POST') return { json: {
      access_token: 'synthetic', refresh_token: 'synthetic', expires_in: 3600, user: actor,
    } };
    if (pathname === '/auth/v1/user' && method === 'GET') return { json: actor };
    if (pathname.endsWith('/sbuild_submit_work_reports_once') && method === 'POST') {
      requests.push({ body, verified });
      return { json: [reportId] };
    }
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
      if (pathname.endsWith('/sbuild_profiles')) return { json: [{ full_name: 'QA', role: 'worker', active: true }] };
      if (pathname.endsWith('/sbuild_projects')) {
        if (searchParams.get('id')?.startsWith('gt.')) { verified = true; return { json: [] }; }
        return { json: [project] };
      }
      return { json: [] };
    }
  });
  try {
    const { page, context } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill('qa@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('nav [data-tab=reports]').click();
    await page.getByText('＋ Новий звіт', { exact: true }).click();
    await page.locator('#reportProject').selectOption(project.id);
    await page.locator('#reportForm [name=description]').fill('Синтетичний звіт після повернення');
    await page.locator('#reportForm [name=quantity]').fill('3');
    await context.setOffline(true);
    await page.locator('#reportSubmit').click();
    await page.locator('#reportSubmissionStatus').filter({ hasText: 'Звіт збережено в цій вкладці.' }).waitFor();
    const submission = await page.evaluate(() => JSON.parse(sessionStorage.getItem(
      Object.keys(sessionStorage).find(key => key.startsWith('sbuild:report-submission:v1:')))).args);
    verified = false;
    await page.evaluate(() => Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' }));
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    assert.equal(requests.length, 0);
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.locator('#reportSubmissionStatus').filter({ hasText: 'Звіт підтверджено сервером.' }).waitFor({timeout:5000});
    assert.deepEqual(requests, [{body:submission,verified:true}]);
    flow.assertClean();
  } finally {
    await browser.close();
  }
});

test('pending report instructions follow UI language without replaying the submission',async()=>{
 const browser=await launchBrowser();
 const actor={id:'10000000-0000-4000-8000-000000000911',aud:'authenticated'};
 const project={id:'10000000-0000-4000-8000-000000000912',name:'Об’єкт звіту'};
 const writes=[];
 const flow=await openPage(browser,({method,pathname,body,searchParams})=>{
   if(pathname==='/auth/v1/token'&&method==='POST')return {json:{access_token:'synthetic',refresh_token:'synthetic',expires_in:3600,user:actor}};
   if(pathname==='/auth/v1/user'&&method==='GET')return {json:actor};
   if(pathname.endsWith('/sbuild_work_report_submission_version')&&method==='GET')return {json:1};
   if(pathname.endsWith('/sbuild_submit_work_reports_once')&&method==='POST'){
     writes.push(body);return {json:null};
   }
   if(method==='GET'&&pathname.startsWith('/rest/v1/')){
     if(pathname.endsWith('/sbuild_profiles'))return {json:[{full_name:'QA',role:'worker',active:true}]};
     if(pathname.endsWith('/sbuild_projects'))return {json:searchParams.get('id')?.startsWith('gt.')?[]:[project]};
     return {json:[]};
   }
 });
 try{
   const {page}=flow;
   await page.goto(siteOrigin+'/app.html');
   await page.waitForFunction(()=>typeof document.querySelector('#login').onsubmit==='function');
   await page.locator('#email').fill('qa@example.invalid');
   await page.locator('#password').fill('mock-password');
   await page.locator('#login button').first().click();
   await page.locator('nav [data-tab=reports]').click();
   await page.getByText('＋ Новий звіт',{exact:true}).click();
   await page.locator('#reportProject').selectOption(project.id);
   await page.locator('#reportForm [name=description]').fill('Синтетична чернетка, не змінювати');
   await page.locator('#reportForm [name=quantity]').fill('3');
   await page.locator('#reportSubmit').click();
   const status=page.locator('#reportSubmissionStatus');
   await status.filter({hasText:'Повтор надішле той самий звіт.'}).waitFor();
   const language=page.locator('select[data-app-language]');
   await language.selectOption('en');
   await status.filter({hasText:'Retry will send the same report.'}).waitFor({timeout:2500});
   await language.selectOption('ru');
   await status.filter({hasText:'Повтор отправит тот же отчёт.'}).waitFor();
   await language.selectOption('uk');
   await status.filter({hasText:'Повтор надішле той самий звіт.'}).waitFor();
   assert.equal(writes.length,1);
   assert.equal(await page.locator('#reportForm [name=description]').inputValue(),'Синтетична чернетка, не змінювати');
   assert.equal(await page.locator('#reportSubmit').isDisabled(),true);
   assert.equal(await page.locator('#reportRetry').isVisible(),true);
   flow.assertClean();
 }finally{await flow.context.close();await browser.close();}
});
