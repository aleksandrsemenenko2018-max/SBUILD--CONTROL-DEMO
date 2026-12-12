const { sheetXml } = require('./spreadsheet-fixture.cjs');
const assert = require('node:assert/strict');
const { join } = require('node:path');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

function fixture() {
  const commands = 'BT /F1 12 Tf 40 150 Td (Painting 12 m2) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + Buffer.byteLength(commands) + ' >>\nstream\n' + commands + '\nendstream'
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((body, index) => {
    const offset = Buffer.byteLength(pdf);
    pdf += (index + 1) + ' 0 obj\n' + body + '\nendobj\n';
    return offset;
  });
  const cross = Buffer.byteLength(pdf);
  pdf += 'xref\n0 6\n0000000000 65535 f \n' + offsets.map(offset => String(offset).padStart(10, '0') + ' 00000 n \n').join('');
  pdf += 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + cross + '\n%%EOF\n';
  return Buffer.from(pdf);
}

async function openEstimate(page) {
  await page.goto(siteOrigin + '/app.html');
  await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
  await page.locator('#email').fill('pdf@example.invalid');
  await page.locator('#password').fill('mock-password');
  await page.locator('#login button').first().click();
  await page.locator('#workspace:not(.hidden)').waitFor({ state: 'attached' });
  await page.locator("#navMenu").click();
  await page.locator('[data-tab="drawings"]:visible').first().click();
  await page.getByText('Попередній кошторис із PDF').click();
}

test('extracts text from a real PDF and exports only reviewed customer rates', async () => {
  const browser = await launchBrowser();
  try {
    const classified = [];
    const project = { id: '00000000-0000-4000-8000-000000000010', name: 'Проєкт PDF', status: 'active' };
    const flow = await openPage(browser, ({ method, pathname, body }) => {
      if (method === 'POST' && pathname === '/functions/v1/sbuild-plan-analysis') {
        classified.push(body);
        return { json: { items: [
          { page: 1, text: 'Painting 12 m2', category: 'painting' },
          { page: 2, text: 'Unsupported amount', category: 'painting' }
        ] } };
      }
      if (method === 'POST' && pathname === '/auth/v1/token') {
        const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated' };
        return { json: { access_token: 'mock-access', refresh_token: 'mock-refresh', token_type: 'bearer', expires_in: 3600, user } };
      }
      if (method === 'GET' && pathname === '/auth/v1/user') return { json: { id: '00000000-0000-4000-8000-000000000001' } };
      if (method === 'GET' && pathname.startsWith('/rest/v1/')) return {
        json: pathname === '/rest/v1/sbuild_profiles' ? [{ full_name: 'QA', role: 'owner', active: true }] : pathname.endsWith('/sbuild_projects') ? [project] : []
      };
    });
    try {
      const { page } = flow;
      await openEstimate(page);
      await page.locator('#pdf').setInputFiles({ name: 'plan.pdf', mimeType: 'application/pdf', buffer: fixture() });
      await page.locator('#analysePdf').click();
      await page.locator('#pdfEstimateStatus').filter({ hasText: 'Знайдено позицій: 1' }).waitFor({ timeout: 20000 });
      assert.equal(await page.getByLabel('Назва · 1').inputValue(), 'Painting');
      assert.equal(await page.getByLabel('Обсяг · 1').inputValue(), '12');
      const classify = page.locator('#pdfClassification');
      await classify.locator('summary').click();
      await classify.locator('select').selectOption(project.id);
      await classify.getByLabel(/Painting 12 m2/).check();
      await classify.getByRole('button', { name: 'Класифікувати вибрані рядки' }).click();
      assert.equal(classified.length, 0);
      await classify.getByLabel(/Дозволяю передати/).check();
      await classify.getByRole('button', { name: 'Класифікувати вибрані рядки' }).click();
      await classify.getByRole('status').filter({ hasText: 'фарбування' }).waitFor();
      assert.deepEqual(classified, [{ projectId: project.id, lines: [{ page: 1, text: 'Painting 12 m2' }] }]);
      assert.doesNotMatch(await classify.getByRole('status').innerText(), /Unsupported amount/);

      await page.getByLabel('Розцінка виконавця · 1').fill('3');
      await page.getByLabel('Розцінка замовника · 1').fill('15');
      await page.getByLabel('Погодити позицію · 1').check();
      const [download] = await Promise.all([
        page.waitForEvent('download'), page.locator('#exportPdfCustomerEstimate').click()
      ]);
      const stream = await download.createReadStream();
      const chunks = [];
      for await (const chunk of stream) chunks.push(chunk);
      assert.match(Buffer.concat(chunks).toString('utf8'), /"Painting";"м²";"12";"15";"180";"1";"Обсяг у PDF: 12 m2"/);
      const [xlsx] = await Promise.all([
        page.waitForEvent('download'), page.locator('#exportPdfCustomerXlsx').click()
      ]);
      assert.equal(xlsx.suggestedFilename(), 'sbuild-estimate-customer.xlsx');
      const sheet = await sheetXml(xlsx);
      assert.match(sheet, /<v>180<\/v>/);
      assert.match(sheet, /Обсяг у PDF: 12 m2/);
      assert.doesNotMatch(sheet, /<v>3<\/v>/);
      const [preview] = await Promise.all([
        page.waitForEvent('popup'), page.locator('#printPdfCustomerEstimate').click()
      ]);
      await preview.getByRole('heading', { name: 'Кошторис замовника' }).waitFor();
      assert.equal((await preview.pdf()).subarray(0, 4).toString(), '%PDF');
      assert.match(await preview.locator('table').innerText(), /Painting.*180/s);
      assert.match(await preview.locator('table').innerText(), /Обсяг у PDF: 12 m2/);
      await preview.close();
      await page.getByText('Розрахувати потребу в матеріалі', { exact: true }).click();
      const material = page.locator('#pdfEstimateMaterialForm');
      await material.locator('[name="work"]').selectOption('0');
      await material.locator('[name="name"]').fill('Фарба');
      await material.locator('[name="unit"]').fill('л');
      await material.locator('[name="rate"]').fill('0.18');
      await material.locator('[name="reserve"]').fill('10');
      await material.getByRole('button', { name: 'Додати розрахунок до кошторису' }).click();
      assert.equal(await page.getByLabel('Обсяг · 2').inputValue(), '2.376');
      assert.equal(await page.getByLabel('Погодити позицію · 2').isChecked(), false);

      flow.assertClean();
    } finally {
      await flow.context.close();
    }
  } finally {
    await browser.close();
  }
});

test('reads a sparse multi-column PDF without substituting prices for quantities', async () => {
  const browser = await launchBrowser();
  try {
    const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated' };
    const flow = await openPage(browser, ({ method, pathname }) => {
      if (method === 'POST' && pathname === '/auth/v1/token') {
        return { json: { access_token: 'mock-access', refresh_token: 'mock-refresh', expires_in: 3600, user } };
      }
      if (method === 'GET' && pathname === '/auth/v1/user') return { json: user };
      if (method === 'GET' && pathname.startsWith('/rest/v1/')) return {
        json: pathname.endsWith('/sbuild_profiles') ? [{ full_name: 'QA', role: 'owner', active: true }] : []
      };
    });
    try {
      const { page } = flow;
      await openEstimate(page);
      await page.locator('#pdf').setInputFiles(join(__dirname, 'fixtures', 'estimate-complex-table.pdf'));
      await page.locator('#analysePdf').click();
      await page.locator('#pdfEstimateStatus').filter({ hasText: 'Знайдено позицій: 3' }).waitFor({ timeout: 20000 });
      const names = await page.locator('#pdfEstimateRows input[aria-label^="Назва"]').evaluateAll(inputs =>
        inputs.map(input => input.value));
      const quantities = await page.locator('#pdfEstimateRows input[aria-label^="Обсяг"]').evaluateAll(inputs =>
        inputs.map(input => input.value));
      assert.deepEqual(names, ['Wall plaster in the south service room', 'Cable route', 'Cleaning beyond table']);
      assert.deepEqual(quantities, ['12.75', '14', '7']);
      for (const name of ['Missing quantity', 'Missing unit', 'Subtotal', 'Conflicting values', 'Rate near the quantity boundary']) {
        assert.match(await page.locator('#pdfEstimateReferences').textContent(), new RegExp(name));
      }
      assert.equal(await page.locator('#pdfEstimateRows input:checked').count(), 0);
      assert.ok(!flow.seen.some(request => request.pathname.startsWith('/functions/')));
      flow.assertClean();
    } finally {
      await flow.context.close();
    }
  } finally {
    await browser.close();
  }
});

test('requires current material approval and confirmation before filling a procurement draft', async () => {
  const browser = await launchBrowser();
  const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated' };
  const project = { id: '00000000-0000-4000-8000-000000000010', name: 'Об’єкт QA', status: 'active' };
  const flow = await openPage(browser, ({ method, pathname }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') {
      return { json: { access_token: 'mock-access', refresh_token: 'mock-refresh', expires_in: 3600, user } };
    }
    if (method === 'GET' && pathname === '/auth/v1/user') return { json: user };
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) return {
      json: pathname.endsWith('/sbuild_profiles')
        ? [{ full_name: 'QA', role: 'owner', active: true }]
        : pathname.endsWith('/sbuild_projects') ? [project] : []
    };
  });
  try {
    const { page } = flow;
    await openEstimate(page);
    await page.locator('#pdf').setInputFiles({ name: 'plan.pdf', mimeType: 'application/pdf', buffer: fixture() });
    await page.locator('#analysePdf').click();
    await page.locator('#pdfEstimateStatus').filter({ hasText: 'Знайдено позицій: 1' }).waitFor({ timeout: 20000 });
    const candidates = page.locator('#pdfEstimateProcurement');
    const transfer = page.locator('#pdfEstimateProcurementDraft');
    await page.getByLabel('Погодити позицію · 1').check();
    assert.equal(await candidates.locator('option').count(), 1);
    assert.ok(await transfer.isDisabled());

    await page.getByText('Розрахувати потребу в матеріалі').click();
    const materialForm = page.locator('#pdfEstimateMaterialForm');
    await materialForm.locator('[name="work"]').selectOption('0');
    await materialForm.locator('[name="name"]').fill('Фарба для стін');
    await materialForm.locator('[name="unit"]').fill('л');
    await materialForm.locator('[name="rate"]').fill('0.4');
    await materialForm.getByRole('button').click();
    assert.equal(await candidates.locator('option').count(), 1);

    const approve = page.getByLabel('Погодити позицію · 2');
    await approve.check();
    await candidates.selectOption('1');
    await page.getByLabel('Обсяг · 2').fill('4.8009');
    assert.ok(!(await approve.isChecked()));
    assert.ok(await transfer.isDisabled());
    await approve.check();
    await candidates.selectOption('1');

    page.once('dialog', dialog => dialog.dismiss());
    await transfer.click();
    assert.ok(await page.locator('#drawings').isVisible());
    assert.equal(await page.locator('#matRequestForm input[name="material"]').inputValue(), '');

    page.once('dialog', dialog => dialog.accept());
    await transfer.click();
    const request = page.locator('#matRequestForm');
    assert.ok(await request.isVisible());
    assert.equal(await request.locator('[name="material"]').inputValue(), 'Фарба для стін');
    assert.equal(await request.locator('[name="unit"]').inputValue(), 'л');
    assert.equal(await request.locator('[name="qty"]').inputValue(), '4.801');
    assert.equal(await request.locator('[name="work"]').inputValue(), '');
    assert.equal(await page.locator('#matZone').inputValue(), '');
    assert.ok(!flow.seen.some(({ pathname, method }) =>
      pathname === '/rest/v1/sbuild_material_requests' && method !== 'GET'));
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('imports an existing CSV estimate locally and requires type review before approval', async () => {
  const browser = await launchBrowser();
  const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated' };
  const flow = await openPage(browser, ({ method, pathname }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') {
      return { json: { access_token: 'mock-access', refresh_token: 'mock-refresh', expires_in: 3600, user } };
    }
    if (method === 'GET' && pathname === '/auth/v1/user') return { json: user };
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
      return { json: pathname.endsWith('/sbuild_profiles') ? [{ full_name: 'QA', role: 'owner', active: true }] : [] };
    }
  });
  try {
    const { page } = flow;
    await openEstimate(page);
    const importer = page.locator('#estimateCsvImport');
    await importer.locator(':scope > summary').click();
    await importer.locator('input[type="file"]').setInputFiles(join(__dirname, 'fixtures', 'existing-estimate.csv'));
    await importer.getByRole('button', { name: 'Прочитати файл' }).click();
    const status = page.locator('#pdfEstimateStatus');
    await status.filter({ hasText: 'Імпортовано позицій: 2' }).waitFor();
    assert.match(await status.innerText(), /Пропущено записів: 1/);
    assert.equal(await page.getByLabel('Назва · 1').inputValue(), 'Фарба "Біла"; матова');
    assert.equal(await page.getByLabel('Розцінка замовника · 1').inputValue(), '');
    assert.equal(await page.getByLabel('Розцінка виконавця · 1').inputValue(), '');
    const untyped = page.getByLabel('Погодити позицію · 2');
    assert.ok(await untyped.isDisabled());
    await page.getByLabel('Тип · 2').selectOption('work');
    await untyped.check();
    const [download] = await Promise.all([
      page.waitForEvent('download'), page.locator('#exportPdfCustomerEstimate').click()
    ]);
    const chunks = [];
    for await (const chunk of await download.createReadStream()) chunks.push(chunk);
    const text = Buffer.concat(chunks).toString('utf8');
    assert.match(text, /"Панель";"шт[.]";"3";"";"";"";"Запис CSV №3: 3 шт";"Робота"/);
    assert.doesNotMatch(text, /987654|765432|матова/);
    assert.ok(!flow.seen.some(({ pathname }) => pathname.startsWith('/functions/')));
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('opens a real XLSX estimate with sparse and invalid values under local review', async () => {
  const browser = await launchBrowser();
  const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated' };
  const flow = await openPage(browser, ({ method, pathname }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') {
      return { json: { access_token: 'mock-access', refresh_token: 'mock-refresh', expires_in: 3600, user } };
    }
    if (method === 'GET' && pathname === '/auth/v1/user') return { json: user };
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
      return { json: pathname.endsWith('/sbuild_profiles') ? [{ full_name: 'QA', role: 'owner', active: true }] : [] };
    }
  });
  try {
    const { page } = flow;
    await openEstimate(page);
    const importer = page.locator('#estimateCsvImport');
    await importer.locator(':scope > summary').click();
    await importer.locator('input[type="file"]').setInputFiles(join(__dirname, 'fixtures', 'existing-estimate.xlsx'));
    await importer.getByRole('button', { name: 'Прочитати файл' }).click();
    const status = page.locator('#pdfEstimateStatus');
    await status.filter({ hasText: 'Імпортовано позицій: 2' }).waitFor();
    assert.match(await status.innerText(), /Пропущено записів: 2.*№ 3, 5/);
    assert.equal(await page.getByLabel('Назва · 1').inputValue(), 'Суміш суха');
    assert.equal(await page.getByLabel('Одиниця · 1').inputValue(), 'кг');
    assert.equal(await page.getByLabel('Обсяг · 1').inputValue(), '12.75');
    assert.equal(await page.getByLabel('Назва · 2').inputValue(), 'Монтаж панелі');
    assert.equal(await page.getByLabel('Розцінка замовника · 1').inputValue(), '');
    assert.ok(!(await page.getByLabel('Погодити позицію · 1').isChecked()));
    assert.ok(await page.getByLabel('Погодити позицію · 2').isDisabled());
    await page.getByLabel('Тип · 2').selectOption('work');
    await page.getByLabel('Погодити позицію · 2').check();
    assert.match(await page.locator('#pdfEstimateRows').innerText(), /Запис XLSX №8: 6,25 m2/);
    assert.ok(!flow.seen.some(({ pathname }) => pathname.startsWith('/functions/')));
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('saves a reviewed XLSX to the chosen project and reopens it in a fresh session', async () => {
  const browser = await launchBrowser();
  const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated' };
  const projectA = '00000000-0000-4000-8000-000000000031';
  const projectB = '00000000-0000-4000-8000-000000000032';
  const reads = [];
  const attempts = [];
  const versions = [];
  const contexts = [];

  async function cabinet() {
    const flow = await openPage(browser, ({ method, pathname, searchParams, body }) => {
      if (method === 'POST' && pathname === '/auth/v1/token') {
        return { json: { access_token: 'mock-access', refresh_token: 'mock-refresh', expires_in: 3600, user } };
      }
      if (pathname === '/auth/v1/user') return { json: user };
      if (pathname.endsWith('/sbuild_save_estimate_review_draft')) {
        attempts.push(body);
        assert.equal(body.p_project_id, projectA);
        assert.deepEqual(Object.keys(body.p_rows[0]).sort(), ['kind', 'label', 'page', 'quantity', 'source', 'unit']);
        const replay = versions.find(item => item.request === body.p_request_id);
        if (replay) {
          assert.deepEqual(body, attempts[0]);
          return { json: replay.revision };
        }
        if (body.p_expected_revision !== versions.length) return { status: 409, json: { code: '40001' } };
        versions.push({ project_id: projectA, rows: body.p_rows, revision: versions.length + 1, request: body.p_request_id });
        if (versions.length === 1) return { status: 503, json: { message: 'Перервана відповідь' } };
        return { json: versions.length };
      }
      if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
        if (pathname.endsWith('/sbuild_profiles')) return { json: [{ full_name: 'QA', role: 'owner', active: true }] };
        if (pathname.endsWith('/sbuild_projects')) return { json: [
          { id: projectA, name: 'Кошторис А' }, { id: projectB, name: 'Кошторис Б' },
        ] };
        if (pathname.endsWith('/sbuild_estimate_review_drafts')) {
          const filter = searchParams.get('project_id');
          reads.push(filter);
          assert.equal(searchParams.get('limit'), '1');
          assert.equal(searchParams.get('order'), 'revision.desc');
          return { json: filter === 'eq.' + projectA ? versions.slice(-1) : [] };
        }
        return { json: [] };
      }
    });
    contexts.push(flow);
    await openEstimate(flow.page);
    return flow.page;
  }

  try {
    const first = await cabinet();
    const importer = first.locator('#estimateCsvImport');
    await importer.locator('summary').click();
    await importer.locator('input').setInputFiles(join(__dirname, 'fixtures', 'existing-estimate.xlsx'));
    await importer.getByRole('button', { name: 'Прочитати файл' }).click();
    await first.getByLabel('Погодити позицію · 1').check();
    await first.getByLabel('Розцінка замовника · 1').fill('9000');
    const panel = first.locator('#estimateReviewDraft');
    await panel.locator('select').selectOption(projectA);
    await panel.locator('[data-estimate-open]').click();
    await panel.getByText('Проєкт ще не має чернетки.').waitFor();
    const save = panel.locator('[data-estimate-save]');
    await save.click();
    await panel.getByText('Перервана відповідь').waitFor();
    await save.click();
    await panel.getByText('Збережено версію 1.').waitFor();
    assert.equal(versions.length, 1);

    await first.getByLabel('Обсяг · 1').fill('15');
    await first.getByLabel('Погодити позицію · 1').check();
    await save.click();
    await panel.getByText('Збережено версію 2.').waitFor();
    assert.deepEqual(versions.map(item => item.rows[0].quantity), [12.75, 15]);
    const attemptsBeforeSwitch = attempts.length;
    await panel.locator('select').selectOption(projectB);
    await panel.locator('[data-estimate-open]').click();
    await panel.getByText('Проєкт ще не має чернетки.').waitFor();
    await save.click();
    await panel.getByText('Вибрані позиції належать чернетці іншого об’єкта.').waitFor();
    assert.equal(attempts.length, attemptsBeforeSwitch);
    await contexts[0].context.close();

    const second = await cabinet();
    const reopened = second.locator('#estimateReviewDraft');
    await reopened.locator('select').selectOption(projectB);
    await reopened.locator('[data-estimate-open]').click();
    await reopened.getByText('Проєкт ще не має чернетки.').waitFor();
    assert.equal(await second.locator('#pdfEstimateRows tr').count(), 0);
    await reopened.locator('select').selectOption(projectA);
    await reopened.locator('[data-estimate-open]').click();
    await reopened.getByText('Відкрито версію 2.').waitFor();
    assert.equal(await second.getByLabel('Обсяг · 1').inputValue(), '15');
    assert.equal(await second.getByLabel('Розцінка замовника · 1').inputValue(), '');
    assert.ok(!(await second.getByLabel('Погодити позицію · 1').isChecked()));

    versions.push({ ...versions.at(-1), revision: 3, request: 'external' });
    await second.getByLabel('Обсяг · 1').fill('18');
    await second.getByLabel('Погодити позицію · 1').check();
    await reopened.locator('[data-estimate-save]').click();
    await reopened.getByText(/Чернетку вже змінено/).waitFor();
    assert.ok(await reopened.locator('[data-estimate-save]').isDisabled());
    assert.deepEqual(reads, ['eq.' + projectA, 'eq.' + projectB, 'eq.' + projectB, 'eq.' + projectA]);
    assert.equal(versions.length, 3);
    for (const flow of contexts) flow.assertClean();
  } finally {
    for (const flow of contexts) await flow.context.close();
    await browser.close();
  }
});
