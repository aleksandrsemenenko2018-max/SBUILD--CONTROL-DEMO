const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('copies an own report and keeps explicitly reviewed catalog links with a dictated draft', async () => {
  const browser = await launchBrowser();
  const id = number => '10000000-0000-4000-8000-' + String(number).padStart(12, '0');
  const user = { id: id(751), aud: 'authenticated' };
  const first = { id: id(752), name: 'Об’єкт А' };
  const second = { id: id(753), name: 'Об’єкт Б' };
  const zone = { id: id(754), name: 'Кімната А' };
  const items = [
    { id: id(755), description: 'Штукатурка', unit: 'м²', catalog_id: id(756) },
    { id: id(757), description: 'Фарбування', unit: 'м²', catalog_id: id(758) }
  ];
  const reports = [
    { id: id(759), worker_id: user.id, project_id: first.id, zone_id: zone.id, work_date: '2026-05-01',
      description: 'Минула робота', quantity: 1.5, unit: 'м²', worker_rate: 200, status: 'owner_approved' },
    { id: id(760), worker_id: id(761), project_id: first.id, zone_id: zone.id, work_date: '2026-04-30',
      description: 'Чужа робота', quantity: 2, unit: 'м²', status: 'owner_approved' }
  ];
  const writes = [];
  const supplements = [];
  let proposal;
  let evidenceRead = 0;
  try {
    const flow = await openPage(browser, ({ method, pathname, searchParams, body }) => {
      if (method === 'POST' && pathname === '/auth/v1/token') return { json: {
        access_token: 'synthetic', refresh_token: 'synthetic', expires_in: 3600, user,
      } };
      if (method === 'GET' && pathname === '/auth/v1/user') return { json: user };
      const rpc = pathname.split('/').at(-1);
      if (method === 'POST' && rpc === 'sbuild_report_evidence_preflight') {
        assert.deepEqual(body, { p_project_id: first.id, p_report_id: reports[0].id });
        evidenceRead++;
        return evidenceRead === 1
          ? { status: 503, json: { message: 'Synthetic unavailable' } }
          : { json: [{ has_linked_checklist: true, linked_checklists_approved: false,
            has_registered_work_photo: true, has_unresolved_linked_defect: false }] };
      }
      if (method === 'POST' && rpc === 'sbuild_list_report_estimate_items') {
        assert.deepEqual(body, { p_project_id: first.id, p_zone_id: zone.id });
        return { json: items };
      }
      if (method === 'POST' && rpc === 'sbuild_list_estimate_operations') {
        assert.deepEqual(body, { p_project_id: first.id, p_zone_id: zone.id });
        return { json: [{ estimate_item_id: items[0].id,
          operation_key: 'plaster.coat', operation_label: 'Нанесення штукатурного шару' }] };
      }
      if (method === 'GET' && rpc === 'sbuild_get_estimate_fixed_worker_rate') {
        assert.equal(searchParams.get('p_project_id'), first.id);
        assert.equal(searchParams.get('p_estimate_item_id'), items[0].id);
        return { json: 125.45 };
      }
      if (method === 'GET' && rpc === 'sbuild_work_report_submission_version') return { json: 1 };
      if (rpc === 'sbuild_propose_additional_work') {
        assert.equal(body.p_project_id, first.id);
        assert.equal(body.p_zone_id, zone.id);
        assert.equal(body.p_worker_rate_minor, 12545);
        assert.equal(body.p_currency, 'UAH');
        proposal = { id: body.p_id, zone_id: body.p_zone_id, description: body.p_description,
          unit: body.p_unit, quantity: body.p_quantity, worker_rate_minor: body.p_worker_rate_minor,
          currency: body.p_currency, status: 'proposed' };
        return { json: body.p_id };
      }
      if (method === 'POST' && rpc === 'sbuild_submit_work_report_supplement') {
        supplements.push(body);
        return supplements.length === 1 ? { status: 503, json: { message: 'Synthetic retry' } } : { json: id(764) };
      }
      if (method === 'POST' && rpc === 'sbuild_submit_work_reports_once') {
        writes.push(body);
        return { json: [id(762), id(763)] };
      }
      if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
        if (rpc === 'sbuild_profiles') return { json: [{ full_name: 'QA', role: 'worker', active: true }] };
        if (rpc === 'sbuild_projects') return { json: [first, second] };
        if (rpc === 'sbuild_zones') return { json: searchParams.get('project_id') === 'eq.' + first.id ? [zone] : [] };
        if (rpc === 'sbuild_work_reports') return { json: reports };
        if (rpc === 'sbuild_additional_work_history') return { json: proposal ? [proposal] : [] };
        return { json: [] };
      }
    });
    try {
      const { page } = flow;
      await page.goto(siteOrigin + '/app.html');
      await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
      await page.locator('#email').fill('prefill@example.invalid');
      await page.locator('#password').fill('mock-password');
      await page.locator('#login button').first().click();
      await page.locator('nav [data-tab=reports]').click();
      await page.getByText('Звіти та погодження', { exact: true }).click();
      const previous = page.locator('#reportList .item').filter({ hasText: 'Минула робота' });
      const foreign = page.locator('#reportList .item').filter({ hasText: 'Чужа робота' });
      assert.equal(await foreign.getByRole('button', { name: 'Копіювати в новий звіт' }).count(), 0);
      const reportSearch = page.getByLabel('Пошук у завантажених звітах');
      await reportSearch.fill('МИНУЛА 2026-05');
      assert.equal(await previous.isVisible(), true);
      assert.equal(await foreign.isVisible(), false);
      await page.getByLabel('Стан звіту').selectOption('returned');
      await page.locator('#reportListEmpty').waitFor();
      await page.getByLabel('Стан звіту').selectOption('owner_approved');
      await reportSearch.fill('');
      const reportSort = page.getByLabel('Упорядкувати звіти');
      await reportSort.selectOption('work-asc');
      assert.match(await page.locator('#reportList .item').first().innerText(), /Чужа робота/);
      await reportSort.selectOption('');

      assert.equal(await foreign.getByText('Комплектність доказів', { exact: true }).count(), 0);
      const evidence = previous.getByText('Комплектність доказів', { exact: true });
      await evidence.click();
      await previous.getByText(/Комплектність доказів недоступна/).waitFor();
      await evidence.click();
      await previous.getByText(/Комплектність доказів недоступна/).waitFor({ state: 'detached' });
      await evidence.click();
      await previous.getByText('Є зареєстроване фото — так', { exact: true }).waitFor();
      assert.equal(await previous.getByText('Усі пов’язані чеклісти погоджено — ні', { exact: true }).count(), 1);
      assert.equal(evidenceRead, 2);
      await previous.getByRole('button', { name: 'Копіювати в новий звіт' }).click();
      const form = page.locator('#reportForm');
      await form.locator('[name="description"]').waitFor();
      assert.equal(await form.locator('[name="description"]').inputValue(), 'Минула робота');
      assert.equal(await form.locator('[name="worker_rate"]').inputValue(), '');
      assert.equal(await form.locator('[name="quantity"]').inputValue(), '1.5');
      assert.equal(await form.locator('#reportZone').inputValue(), zone.id);
      assert.equal(writes.length, 0);

      await form.getByRole('button', { name: 'Показати позиції кошторису цієї зони' }).click();
      await form.getByLabel('Позиція кошторису для одного обсягу').locator('option').filter({ hasText: 'Штукатурка' })
        .waitFor({ state: 'attached' });
      await form.locator('[data-estimate-item]').selectOption(items[0].id);
      await form.getByRole('button', { name: 'Операція позиції кошторису' }).click();
      await form.getByText('Нанесення штукатурного шару', { exact:true }).waitFor();
      assert.equal(await form.getByRole('button', { name: 'Прив’язати операцію' }).isVisible(), false);
      await form.getByText('Фіксована розцінка працівнику', { exact: true }).click();
      await form.getByRole('button', { name: 'Використати розцінку у звіті' }).click();
      assert.equal(await form.locator('[name="worker_rate"]').inputValue(), '125.45');
      await form.locator('[data-estimate-item]').selectOption('');
      await form.locator('[name="worker_rate"]').fill('');
      await page.locator('#dictatedWorkFold > summary').click();
      const preview = page.locator('#dictatedWorkPanel');
      await preview.getByLabel('Український текст робіт').fill('Кімната А | Штукатурка | 2 м²; Кімната А | Фарбування | 3 м²');
      await preview.getByRole('button', { name: 'Розібрати текст' }).click();
      assert.equal(await preview.getByRole('button', { name: 'Перенести в чернетку' }).isDisabled(), true);
      await preview.getByLabel('Підтверджую перевірені рядки').check();
      page.once('dialog', dialog => dialog.accept());
      await preview.getByRole('button', { name: 'Перенести в чернетку' }).click();
      await preview.getByText('Рядки перенесено в чернетку. Звіт ще не надіслано.').waitFor();
      assert.equal(writes.length, 0);

      await form.locator('#reportDraftSave').click();
      await form.locator('#reportProject').selectOption(second.id);
      await form.locator('#reportProject').selectOption(first.id);
      await form.locator('#reportDraftRestore').click();
      await page.waitForFunction(zoneId => document.querySelector('#reportZone').value === zoneId, zone.id);
      await form.locator('#reportSubmit').click();
      await form.locator('#reportSubmissionStatus').filter({ hasText: 'Звіт підтверджено сервером.' }).waitFor();
      assert.equal(writes.length, 1);
      assert.deepEqual(writes[0].p_measures, items.map((item, index) => ({
        description: item.description, quantity: index + 2, unit: item.unit,
        worker_rate: null, client_rate: null, estimate_item_id: item.id, catalog_id: item.catalog_id
      })));
      await form.locator('#reportZone').selectOption(zone.id);
      await page.locator('#workCatalogFold > summary').click();
      const breaker = page.locator('[data-breaker-counter]');
      await breaker.locator('summary').click();
      await breaker.locator('[data-breaker-mode]').selectOption('poles');
      await breaker.getByLabel('Кількість автоматів').fill('3');
      await breaker.getByLabel('Полюсів в одному автоматі').fill('2');
      await breaker.getByRole('button', { name: 'Порахувати автомати' }).click();
      await breaker.getByText('Полюсів: 6 · автоматів: 3', { exact: true }).waitFor();
      await breaker.getByRole('button', { name: 'Перенести кількість у чернетку' }).click();
      await breaker.getByText(/Звіт ще не надіслано/).waitFor();
      assert.equal(await form.locator('[name="unit"]').inputValue(), 'полюс');
      assert.equal(await form.locator('[name="quantity"]').inputValue(), '6');
      assert.equal(writes.length, 1);
      if (!(await previous.isVisible())) {
        await page.getByText('Звіти та погодження', { exact: true }).click();
      }
      assert.equal(await foreign.getByText('Додати пропущену роботу', { exact: true }).count(), 0);
      await previous.getByText('Додати пропущену роботу', { exact: true }).click();
      const supplement = previous.locator('details').filter({ hasText: 'Додати пропущену роботу' });
      await supplement.getByLabel('Вид робіт').fill('Пропущене фарбування');
      await supplement.getByLabel('Обсяг').fill('6');
      const addSupplement = supplement.getByRole('button', { name: 'Подати окремий звіт' });
      await addSupplement.click();
      await supplement.getByText('Не вдалося подати роботу. Повторіть спробу.').waitFor();
      await Promise.all([
        page.waitForResponse(response => response.url().endsWith('/rpc/sbuild_submit_work_report_supplement') && response.ok()),
        addSupplement.click(),
      ]);
      assert.equal(supplements.length, 2);
      assert.deepEqual(supplements[0], supplements[1]);
      assert.equal(supplements[1].p_source_report_id, id(759));
      assert.equal(supplements[1].p_quantity, 6);
      const extra = page.locator('#additionalWorkProposals');
      await extra.locator('summary').click();
      await extra.getByLabel('Об’єкт').selectOption(first.id);
      await extra.getByLabel('Зона').selectOption(zone.id);
      await extra.getByLabel('Опис додаткової роботи').fill('Додаткове оздоблення');
      await extra.getByLabel('Обсяг').fill('2');
      await extra.getByLabel('Запропонована ставка працівника').fill('125,45');
      await extra.getByLabel('Валюта ставки').selectOption('UAH');
      await extra.getByRole('button', { name: 'Подати додаткову роботу' }).click();
      await extra.getByText(/Додаткове оздоблення · 2 м² · Подано/).waitFor();
      assert.equal(writes.length, 1);
      flow.assertClean();
    } finally {
      await flow.context.close();
    }
  } finally {
    await browser.close();
  }
});
