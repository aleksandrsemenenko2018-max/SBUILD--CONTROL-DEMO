const { sheetXml } = require('./spreadsheet-fixture.cjs');
const assert = require('node:assert/strict');
const { join } = require('node:path');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

function fixture(secondPage = false, line = 'Painting 12 m2') {
  const commands = 'BT /F1 12 Tf 40 150 Td (' + line + ') Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + Buffer.byteLength(commands) + ' >>\nstream\n' + commands + '\nendstream'
  ];
  if (secondPage) {
    const drawing = '0 0 1 rg 0 0 300 200 re f';
    objects[1] = '<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 2 >>';
    objects.push(
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 7 0 R >>',
      '<< /Length ' + Buffer.byteLength(drawing) + ' >>\nstream\n' + drawing + '\nendstream'
    );
  }
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((body, index) => {
    const offset = Buffer.byteLength(pdf);
    pdf += (index + 1) + ' 0 obj\n' + body + '\nendobj\n';
    return offset;
  });
  const cross = Buffer.byteLength(pdf);
  pdf += 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n' + offsets.map(offset => String(offset).padStart(10, '0') + ' 00000 n \n').join('');
  pdf += 'trailer\n<< /Size ' + (objects.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + cross + '\n%%EOF\n';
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
      await page.getByText('Креслення та перегляд PDF', { exact: true }).click();
      await page.locator('#pdf').setInputFiles({ name: 'two-pages.pdf', mimeType: 'application/pdf', buffer: fixture(true) });
      for (const [number, expected] of [[1, [255, 255, 255, 255]], [2, [0, 0, 255, 255]]]) {
        await page.locator('#page').fill(String(number));
        await page.locator('#openPdf').click();
        const canvas = page.locator('#drawingPagePreview canvas[aria-label="Сторінка ' + number + ' з 2"]');
        await canvas.waitFor({ timeout: 20000 });
        const pixel = await canvas.evaluate(element => Array.from(element.getContext('2d').getImageData(5, 5, 1, 1).data));
        assert.deepEqual(pixel, expected);
      }
      await page.locator('#page').fill('3');
      await page.locator('#openPdf').click();
      await page.locator('#drawingPageStatus').filter({ hasText: 'У PDF сторінок: 2.' }).waitFor();
      assert.equal(await page.locator('#drawingPagePreview canvas').count(), 0);
      await page.locator('#pdf').setInputFiles({ name: 'plan.pdf', mimeType: 'application/pdf', buffer: fixture(true) });
      await page.getByText('Попередній кошторис із PDF', { exact: true }).click();
      await page.locator('#analysePdf').click();
      await page.locator('#pdfEstimateStatus').filter({ hasText: 'Знайдено позицій: 1' }).waitFor({ timeout: 20000 });
      assert.match(await page.locator('#pdfEstimateStatus').textContent(), /частковий результат: сторінки без тексту: 2\./u);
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
      const evidence = preview.locator('table[data-estimate-print-evidence]');
      assert.match(await evidence.innerText(), /Painting.*180/s);
      assert.match(await evidence.innerText(), /Обсяг у PDF: 12 m2/);
      assert.deepEqual(await preview.locator('h2').allTextContents(), [
        'Зведення кошторису', 'Роботи · Без підтвердженого приміщення', 'Деталі та підстави обсягів',
      ]);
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

test('320px estimate worksheet scroll stays inside the review region', async t => {
  const browser = await launchBrowser();
  let activeContext;
  t.after(async () => {
    try { await activeContext?.close(); }
    finally { await browser.close(); }
  });
  const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated' };
  const flow = await openPage(browser, ({method, pathname}) => {
    if (method === 'POST' && pathname === '/auth/v1/token') {
      return {json: {access_token: 'mock-access', refresh_token: 'mock-refresh', expires_in: 3600, user}};
    }
    if (method === 'GET' && pathname === '/auth/v1/user') return {json: user};
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
      return {json: pathname.endsWith('/sbuild_profiles') ? [{full_name: 'QA', role: 'owner', active: true}] : []};
    }
  }, {
    viewport: {width: 320, height: 640},
    screen: {width: 320, height: 640},
    isMobile: true,
    hasTouch: true,
  });
  activeContext = flow.context;
  const {page} = flow;
  await openEstimate(page);
  const importer = page.locator('#estimateCsvImport');
  await importer.locator(':scope > summary').tap();
  await importer.locator('input[type="file"]').setInputFiles({
    name: 'narrow-estimate.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Позиція;Одиниця;Обсяг;Тип\nМонтаж панелі;м²;24,5;Робота\n', 'utf8'),
  });
  await importer.getByRole('button', {name: 'Прочитати файл'}).tap();
  await page.locator('#pdfEstimateStatus').filter({hasText: 'Імпортовано позицій: 1'}).waitFor();

  const region = page.locator('#pdfEstimateTableRegion');
  await region.scrollIntoViewIfNeeded();
  const position = await region.evaluate(element => {
    element.scrollLeft = element.scrollWidth;
    const bounds = element.getBoundingClientRect();
    const lastHeader = element.querySelector('thead th:last-child');
    const last = lastHeader.getBoundingClientRect();
    const clientLeft = bounds.left + element.clientLeft;
    const clientTop = bounds.top + element.clientTop;
    const left = Math.max(last.left, clientLeft, 0);
    const top = Math.max(last.top, clientTop, 0);
    const right = Math.min(last.right, clientLeft + element.clientWidth, innerWidth);
    const bottom = Math.min(last.bottom, clientTop + element.clientHeight, innerHeight);
    const headerHit = right - left > 1 && bottom - top > 1 &&
      lastHeader.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2));
    return {
      overflow: element.scrollWidth > element.clientWidth, offset: element.scrollLeft,
      inside: bounds.left >= -1 && bounds.right <= innerWidth + 1,
      lastReachable: last.right <= clientLeft + element.clientWidth + 1 && headerHit,
    };
  });
  assert.equal(position.overflow, true);
  assert.ok(position.offset > 0);
  assert.equal(position.inside, true);
  assert.equal(position.lastReachable, true);
  const assertDocumentFits = async () => assert.equal(await page.evaluate(() =>
    innerWidth === 320 && document.scrollingElement.scrollWidth <= innerWidth + 1 && scrollX === 0), true);
  await assertDocumentFits();

  await page.locator('details:has(> #pdfEstimateMaterialForm) > summary').tap();
  const calculator = page.locator('#pdfEstimateMaterialForm');
  await calculator.waitFor({state: 'visible'});
  const button = calculator.getByRole('button', {name: 'Додати розрахунок до кошторису'});
  await button.tap({trial: true});
  assert.equal(await button.evaluate(control => {
    const rect = control.getBoundingClientRect();
    return rect.left >= -1 && rect.right <= innerWidth + 1;
  }), true);
  await assertDocumentFits();
  flow.assertClean();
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
    await page.getByLabel('Обсяг · 2').fill('24.5');
    await page.getByLabel('Розцінка замовника · 2').fill('12.34');
    await page.getByLabel('Погодити позицію · 2').check();
    const [exported] = await Promise.all([
      page.waitForEvent('download'), page.locator('#exportPdfCustomerXlsx').click()
    ]);
    const sheet = await sheetXml(exported);
    assert.match(sheet, /<c r="C2"><v>24\.5<\/v><\/c>/);
    assert.match(sheet, /<v>302\.33<\/v>/);
    await importer.locator('input[type="file"]').setInputFiles({
      name: 'round-trip.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: await require('node:fs/promises').readFile(await exported.path())
    });
    page.once("dialog", dialog => dialog.accept());
    await importer.getByRole('button', { name: 'Прочитати файл' }).click();
    await status.filter({ hasText: 'Імпортовано позицій: 1' }).waitFor();
    assert.equal(await page.getByLabel('Назва · 1').inputValue(), 'Монтаж панелі');
    assert.equal(await page.getByLabel('Обсяг · 1').inputValue(), '24.5');
    assert.equal(await page.getByLabel('Тип · 1').inputValue(), 'work');
    assert.equal(await page.getByLabel('Розцінка замовника · 1').inputValue(), '');
    assert.equal(await page.getByLabel('Погодити позицію · 1').isChecked(), false);
    assert.ok(!flow.seen.some(({ pathname }) => pathname.startsWith('/functions/')));
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('saves an XLSX review draft with an idempotent retry and reopens after a version conflict', async () => {
  const browser = await launchBrowser();
  const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated' };
  const project = { id: '00000000-0000-4000-8000-000000000010', name: 'Об’єкт QA', status: 'active' };
  const drafts = [];
  const saves = [];
  const reads = [];
  const approvals = [];
  const workLinks = [];
  const draftWork = [];
  const promotedWork = [];
  const draftItem = '00000000-0000-4000-8000-000000000088';
  const confirmedCatalogue = '00000000-0000-4000-8000-000000000089';
  let catalogueItemAvailable = false;
  const issueZone = '00000000-0000-4000-8000-000000000079';
  const capsWrites = [];
  const mock = ({ method, pathname, body }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') {
      return { json: { access_token: 'mock-access', refresh_token: 'mock-refresh', expires_in: 3600, user } };
    }
    if (method === 'GET' && pathname === '/auth/v1/user') return { json: user };
    if (pathname.endsWith('/sbuild_get_plan_analysis_caps')) {
      return { json: [{ deployment_cap: 30, actor_cap: 3, deployment_reserved: 2, actor_reserved: 1 }] };
    }
    if (pathname.endsWith('/sbuild_set_plan_analysis_caps')) {
      capsWrites.push(body);
      return { json: [{ deployment_cap: body.p_deployment_cap, actor_cap: body.p_actor_cap,
        deployment_reserved: 2, actor_reserved: 1 }] };
    }
    if (method === 'GET' && pathname.endsWith('/sbuild_estimate_import_version_approvals')) {
      return { json: approvals.length ? [{ approved_at: '2026-12-12T10:00:00Z' }] : [] };
    }
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) return {
      json: pathname.endsWith('/sbuild_profiles') ? [{ full_name: 'QA', role: 'owner', active: true }]
        : pathname.endsWith('/sbuild_projects') ? [project]
        : pathname.endsWith('/sbuild_zones') ? [{ id: issueZone, project_id: project.id, name: 'Кімната Б' }] : []
    };
    if (method !== 'POST' || body?.p_project_id !== project.id) return;
    const latest = drafts.at(-1);
    const metadata = ({ rows, ...item }) => item;
    switch (pathname) {
      case '/rest/v1/rpc/sbuild_list_estimate_imports':
        return { json: latest ? [metadata(latest)] : [] };
      case '/rest/v1/rpc/sbuild_list_estimate_import_versions':
        if (body.p_import_id !== latest?.import_id) return;
        return { json: drafts.toReversed().map(metadata) };
      case '/rest/v1/rpc/sbuild_get_estimate_import':
        if (body.p_import_id !== latest?.import_id) return;
        reads.push(body);
        return { json: body.p_version == null ? latest : drafts.find(draft => draft.version === body.p_version) };
      case '/rest/v1/rpc/sbuild_approve_estimate_import_version':
        approvals.push(body);
        return { json: body.p_operation_id };
      case '/rest/v1/rpc/sbuild_review_approved_import_work_link':
        assert.equal(approvals.at(-1)?.p_version, body.p_version);
        return { json: { ...metadata(latest), is_latest: true, approved_at: null, rows: [
          { row_number: 1, label: 'Суміш суха', kind: 'material', unit: 'кг', quantity: 12.75, candidates: [] },
          { row_number: 2, label: 'Монтаж панелі', kind: 'work', unit: 'м²', quantity: 6.25,
            candidates: catalogueItemAvailable ? [{ id: draftItem, description: 'Панель чинна', zone_name:'Кімната Б' }] : [] },
        ] } };
      case '/rest/v1/rpc/sbuild_draft_approved_import_work':
        draftWork.push(body);
        return { json: draftItem };
      case '/rest/v1/rpc/sbuild_read_import_work_draft':
        assert.equal(body.p_row_number, 2);
        return { json: { id: draftItem, status:'draft', candidates:[{id:confirmedCatalogue,title:'Погоджений вид робіт'}] } };
      case '/rest/v1/rpc/sbuild_promote_import_work_draft':
        promotedWork.push(body);
        catalogueItemAvailable = true;
        return { json: draftItem };
      case '/rest/v1/rpc/sbuild_link_approved_import_work':
        workLinks.push(body);
        return { json: metadata(latest) };
      case '/rest/v1/rpc/sbuild_save_estimate_import': {
        saves.push(body);
        if (saves.length === 2) return { json: metadata(latest) };
        if (saves.length === 3) {
          drafts.push({ ...latest, version: 2, title: 'Чернетка іншого редактора' });
          return { status: 409, json: { code: '40001', message: 'version conflict' } };
        }
        const saved = {
          import_id: body.p_import_id, version: (latest?.version ?? 0) + 1,
          title: body.p_title, rows: body.p_rows, project_id: project.id,
          row_count: body.p_rows.length, created_at: '2026-12-12T09:00:00Z'
        };
        drafts.push(saved);
        if (saves.length === 1) return { status: 503, json: { message: 'Тимчасова помилка' } };
        return { json: metadata(saved) };
      }
    }
  };
  const flow = await openPage(browser, mock);
  let fresh;

  try {
    const { page } = flow;
    await openEstimate(page);
    const caps = page.locator('#planAnalysisCaps');
    await caps.locator('summary').click();
    await caps.getByText('Зарезервовані виклики за 24 години: 2 загалом, 1 для вашого облікового запису.').waitFor();
    await caps.locator('[name=deployment]').fill('0');
    await caps.getByRole('button', { name: 'Зберегти ліміти аналізу' }).click();
    await caps.getByText(/Нові виклики призупинено/).waitFor();
    assert.deepEqual(capsWrites, [{ p_deployment_cap: 0, p_actor_cap: 3 }]);
    assert.ok(!flow.seen.some(({ pathname }) => pathname.endsWith('/sbuild-plan-analysis')));
    await caps.locator('summary').click();
    const panel = page.locator('#estimateImportPanel');
    const control = name => panel.locator('[data-estimate-' + name + ']');
    const status = panel.getByRole('status');
    const importer = page.locator('#estimateCsvImport');
    await control('project').selectOption(project.id);
    await control('new').click();
    await importer.locator(':scope > summary').click();
    await importer.locator('input[type=file]').setInputFiles(join(__dirname, 'fixtures', 'existing-estimate.xlsx'));
    await importer.getByRole('button', { name: 'Прочитати файл' }).click();
    await page.locator('#pdfEstimateStatus').filter({ hasText: 'Імпортовано позицій: 2' }).waitFor();
    await control('title').fill('Перевірка XLSX');

    await control('save').click();
    await status.filter({ hasText: /^Не вдалося виконати операцію з чернеткою\.$/u }).waitFor();
    assert.equal(saves.length, 1);
    assert.equal(await control('save').isEnabled(), true);
    assert.doesNotMatch(await status.textContent(), /Тимчасова помилка|Збережено версію/u);
    await control('save').click();
    await status.filter({ hasText: 'Збережено версію 1.' }).waitFor();
    assert.equal(saves.length, 2);
    assert.deepEqual(saves[1], saves[0]);
    assert.match(saves[0].p_import_id, /^[0-9a-f-]{36}$/u);
    assert.match(saves[0].p_operation_id, /^[0-9a-f-]{36}$/u);
    assert.equal(saves[0].p_expected_version, 0);
    assert.equal(saves[0].p_title, 'Перевірка XLSX');
    assert.deepEqual(saves[0].p_rows.map(({ label, unit, quantity }) => ({ label, unit, quantity })), [
      { label: 'Суміш суха', unit: 'кг', quantity: 12.75 },
      { label: 'Монтаж панелі', unit: 'м²', quantity: 6.25 },
    ]);
    assert.match(saves[0].p_rows[1].source, /XLSX №8/u);
    const importId = saves[0].p_import_id;
    await control('import').locator('option').filter({ hasText: 'Перевірка XLSX · v1' }).waitFor({ state: 'attached' });
    await control('version').selectOption('1');
    page.once('dialog', dialog => dialog.accept());
    await control('open').click();
    await status.filter({ hasText: 'Відкрито версію 1.' }).waitFor();
    assert.deepEqual(reads[0], { p_project_id: project.id, p_import_id: importId, p_version: 1 });

    await control('title').fill('Застаріле редагування');
    await control('save').click();
    await status.filter({ hasText: 'Чернетку вже змінено' }).waitFor();
    assert.ok(await control('save').isDisabled());
    assert.equal(drafts.length, 2);
    assert.equal(saves[2].p_import_id, importId);
    assert.equal(saves[2].p_expected_version, 1);
    assert.notEqual(saves[2].p_operation_id, saves[1].p_operation_id);

    await control('version').selectOption('');
    page.once('dialog', dialog => dialog.accept());
    await control('open').click();
    await status.filter({ hasText: 'Відкрито версію 2.' }).waitFor();
    assert.deepEqual(reads[1], { p_project_id: project.id, p_import_id: importId });
    assert.equal(await control('title').inputValue(), 'Чернетка іншого редактора');
    assert.equal(await page.getByLabel('Назва · 1').inputValue(), 'Суміш суха');
    await control('title').fill('Оновлено після повторного відкриття');
    await control('save').click();
    await status.filter({ hasText: 'Збережено версію 3.' }).waitFor();
    assert.equal(saves[3].p_expected_version, 2);
    assert.equal(saves[3].p_import_id, importId);
    assert.notEqual(saves[3].p_operation_id, saves[2].p_operation_id);
    assert.equal(drafts.length, 3);
    fresh = await openPage(browser, mock);
    await openEstimate(fresh.page);
    const restored = fresh.page.locator('#estimateImportPanel');
    await restored.locator('[data-estimate-project]').selectOption(project.id);
    await restored.locator('[data-estimate-import]').selectOption(importId);
    await restored.locator('[data-estimate-open]').click();
    await restored.getByRole('status').getByText('Відкрито версію 3.').waitFor();
    assert.equal(await restored.locator('[data-estimate-title]').inputValue(), 'Оновлено після повторного відкриття');
    const approve = restored.locator('[data-estimate-approve]');
    const approvalStatus = restored.locator('[data-estimate-approval-status]');
    const reviewLink = restored.locator('[data-estimate-review-work-link]');
    assert.ok(await reviewLink.isDisabled());
    await restored.locator('[data-estimate-check-approval]').click();
    await approvalStatus.filter({ hasText: 'Версія 3 ще не погоджена.' }).waitFor();
    await restored.locator('[data-estimate-title]').fill('Незбережена зміна');
    await approve.click();
    await approvalStatus.filter({ hasText: 'Збережіть редагування або відкрийте збережену версію повторно.' }).waitFor();
    assert.deepEqual(approvals, []);
    await restored.locator('[data-estimate-title]').fill('Оновлено після повторного відкриття');
    fresh.page.once('dialog', dialog => dialog.accept());
    await approve.click();
    await approvalStatus.filter({ hasText: 'Погоджено версію 3.' }).waitFor();
    assert.equal(approvals.length, 1);
    assert.equal(approvals[0].p_project_id, project.id);
    assert.equal(approvals[0].p_import_id, importId);
    assert.equal(approvals[0].p_version, 3);
    await reviewLink.click();
    const mapped = restored.locator('[data-estimate-work-link-rows]');
    const draftAction = mapped.getByRole('button', { name: 'Створити чернетку позиції' });
    await draftAction.click();
    await restored.getByText('Спочатку виберіть зону цієї роботи.').waitFor();
    assert.deepEqual(draftWork, []);
    await mapped.getByLabel('Зона нової чернетки: Монтаж панелі', { exact: true }).selectOption(issueZone);
    fresh.page.once('dialog', dialog => dialog.accept());
    await draftAction.click();
    await restored.getByText(/Чернетку створено/).waitFor();
    assert.deepEqual(draftWork,[{ p_project_id: project.id, p_import_id: importId, p_version: 3, p_row_number: 2, p_zone_id: issueZone }]);
    assert.deepEqual(workLinks, []);
    await mapped.getByRole('button',{name:'Підготувати погодження чернетки'}).click();
    await mapped.getByLabel('Каталог для чернетки: Монтаж панелі').selectOption(confirmedCatalogue);
    await mapped.getByLabel('Підстава погодження: Монтаж панелі').fill('Планові обсяги звірено');
    fresh.page.once('dialog', dialog => dialog.accept());
    await mapped.getByRole('button',{name:'Погодити позицію без ставок'}).click();
    await restored.getByText(/Позицію погоджено без ставок/).waitFor();
    assert.deepEqual(promotedWork,[{p_project_id:project.id,p_import_id:importId,p_version:3,p_row_number:2,
      p_catalogue_id:confirmedCatalogue,p_reason:'Планові обсяги звірено'}]);
    assert.deepEqual(workLinks, []);
    await reviewLink.click();
    await mapped.getByLabel(/Монтаж панелі/).selectOption(draftItem);
    assert.deepEqual(workLinks, []);
    fresh.page.once('dialog', dialog => dialog.accept());
    await mapped.getByRole('button', { name: 'Зберегти зіставлення' }).click();
    await restored.getByText(/Відповідність збережено/).waitFor();
    assert.deepEqual(workLinks, [{ p_project_id: project.id, p_import_id: importId, p_version: 3, p_mapping: { 2: draftItem } }]);
    assert.equal(saves.length, 4);
    assert.equal(await fresh.page.getByLabel('Розцінка виконавця · 1').inputValue(), '');
    assert.ok(!(await fresh.page.getByLabel('Погодити позицію · 1').isChecked()));
    flow.assertClean();
    fresh.assertClean();
  } finally {
    await fresh?.context.close();
    await flow.context.close();
    await browser.close();
  }
});

test('opens a private project PDF in the page viewer and removes it when the project changes', async () => {
  const browser = await launchBrowser();
  const id = number => '10000000-0000-4000-8000-' + String(number).padStart(12, '0');
  const user = { id: id(901), aud: 'authenticated' };
  const first = { id: id(902), name: 'Архів А', status: 'active' };
  const second = { id: id(903), name: 'Архів Б', status: 'active' };
  const drawing = fixture();
  const path = first.id + '/project/' + id(905) + '.pdf';
  const record = {
    id: id(904), project_id: first.id, room_id: null, title: 'Приватний план',
    storage_path: path, file_size: drawing.length
  };
  const downloads = [];
  try {
    const flow = await openPage(browser, ({ method, pathname, searchParams, authorization }) => {
      if (method === 'POST' && pathname === '/auth/v1/token') return { json: {
        user, access_token: 'mock-access', refresh_token: 'mock-refresh', token_type: 'bearer', expires_in: 3600
      } };
      if (method === 'GET' && pathname === '/auth/v1/user') return { json: user };
      if (method === 'GET' && pathname === '/storage/v1/object/sbuild-project-pdfs/' + path) {
        assert.equal(authorization, 'Bearer mock-access');
        downloads.push(pathname);
        return { body: drawing, headers: { 'content-type': 'application/pdf' } };
      }
      if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
        if (pathname.endsWith('/sbuild_profiles')) return { json: [{ role: 'worker', active: true, full_name: 'QA' }] };
        if (pathname.endsWith('/sbuild_projects')) return { json: [first, second] };
        if (pathname.endsWith('/sbuild_project_pdf_remarks')) {
          assert.equal(searchParams.get('pdf_id'), 'eq.' + record.id);
          assert.equal(searchParams.get('page_number'), 'eq.1');
          return { json: [{ id: id(906), pdf_id: record.id, page_number: 1,
            x: 0.5, y: 0.25, note: 'Перевірити примикання' }] };
        }
        if (pathname.endsWith('/sbuild_project_pdfs')) {
          return { json: searchParams.get('project_id') === 'eq.' + first.id ? [record] : [] };
        }
        return { json: [] };
      }
    });
    try {
      const { page } = flow;
      await openEstimate(page);
      const archive = page.locator('#privateDrawingArchive');
      await archive.locator(':scope > summary').click();
      await archive.getByRole('button', { name: 'Відкрити PDF' }).click();
      await page.locator('#drawingOpenedName').filter({ hasText: record.title }).waitFor();
      await page.locator('#openPdf').click();
      await page.locator('#drawingPagePreview canvas[aria-label="Сторінка 1 з 1"]').waitFor({ timeout: 20000 });
      const remarks = page.locator('#drawingPageRemarks');
      await remarks.getByText('Перевірити примикання', { exact: true }).waitFor();
      assert.equal(await remarks.locator('[data-remark-editor]').isVisible(), false);
      assert.equal(downloads.length, 1);
      await archive.locator(':scope > summary').click();
      await page.locator('#privateDrawingProject').selectOption(second.id);
      await archive.getByText('Збережених PDF ще немає.').waitFor();
      assert.equal(await page.locator('#drawingPagePreview canvas').count(), 0);
      assert.equal(await page.locator('#drawingOpenedName').textContent(), '');
      assert.equal(await remarks.isVisible(), false);
      flow.assertClean();
    } finally {
      await flow.context.close();
    }
  } finally {
    await browser.close();
  }
});

async function openPdfComponent(page, classifier = '<script type="module" src="/modules/pdf-estimate-ui.js"></script>') {
  const url=siteOrigin+'/pdf-component-test.html';
    await page.route(url,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:`
      <!doctype html><input id="pdf" type="file"><input id="estimateCsvFile" type="file">
      <div id="pdfEstimateRows"></div><p id="pdfEstimateStatus"></p><pre id="pdfEstimateReferences"></pre>
      <form id="pdfEstimateMaterialForm"><select name="work"></select></form>
      <select id="pdfEstimateProcurement"></select>
      ${['analysePdf','readEstimateCsv','pdfEstimateProcurementDraft','addPdfEstimateRow',
        'exportPdfWorkerEstimate','exportPdfCustomerEstimate','exportPdfWorkerXlsx','exportPdfCustomerXlsx',
        'printPdfWorkerEstimate','printPdfCustomerEstimate'].map(id=>'<button id="'+id+'">Run</button>').join('')}
      ${classifier}`}));
    await page.goto(url);
}

test('replacing a stalled PDF cancels that read and leaves the next file usable', async () => {
  const browser = await launchBrowser();
  const flow=await openPage(browser,()=>undefined);
  try {
    const {page}=flow;
    await page.route(siteOrigin + '/modules/vendor-pdfjs.js',route=>route.fulfill({
      contentType:'application/javascript',headers:{'access-control-allow-origin':'*'},
      body:`export const GlobalWorkerOptions={};
      window.qaPdfReads=[];
      export function getDocument(){
        const n=window.qaPdfReads.length;
        const next={destroyed:0};
        window.qaPdfReads.push(next);
        const promise=new Promise(resolve=>{ next.release=()=>resolve({numPages:1,
          async getPage(){return {async getTextContent(){return {items:[{str:n?'New work 22 m2':'Old work 90 m2',width:100,transform:[1,0,0,1,20,80]}]};}};}});});
        return {promise,async destroy(){next.destroyed++;}};
      }`,
    }));

    await openPdfComponent(page);

    const input=page.locator('#pdf'), analyse=page.locator('#analysePdf'), data=fixture();
    await input.setInputFiles({name:'old.pdf',mimeType:'application/pdf',buffer:data});
    await analyse.click();
    await page.waitForFunction(()=>window.qaPdfReads?.length===1);
    await input.setInputFiles({name:'new.pdf',mimeType:'application/pdf',buffer:data});
    await page.waitForFunction(()=>window.qaPdfReads[0].destroyed===1);
    await analyse.click();
    await page.waitForFunction(()=>window.qaPdfReads.length===2);
    await page.evaluate(async()=>{window.qaPdfReads[0].release();await new Promise(requestAnimationFrame);});
    assert.equal(await analyse.isDisabled(),true);
    await page.evaluate(()=>window.qaPdfReads[1].release());
    await page.getByLabel('Назва · 1').waitFor();
    assert.equal(await page.getByLabel('Назва · 1').inputValue(),'New work');
    assert.equal(await page.getByLabel('Обсяг · 1').inputValue(),'22');
    assert.equal(await page.evaluate(()=>window.qaPdfReads[0].destroyed),1);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('classification consent and delayed result are cleared if the selected project is removed', async () => {
  const browser=await launchBrowser();
  const flow=await openPage(browser,()=>undefined);
  try {
    const {page}=flow;
    await page.route(siteOrigin + '/modules/vendor-pdfjs.js', route=>route.fulfill({
      contentType:'application/javascript', headers:{'access-control-allow-origin':'*'},
      body:`export const GlobalWorkerOptions={};
      export function getDocument(){
        return {async destroy(){}, promise:Promise.resolve({numPages:1,
          async getPage(){return {async getTextContent(){return {items:[{str:'Painting 12 m2',width:100,transform:[1,0,0,1,20,80]}]};}};}})};
      }`
    }));
    await openPdfComponent(page,`
      <section id="pdfClassification"><form>
        <select name="project"></select><div data-classification-lines></div>
        <input name="consent" type="checkbox"><button type="submit">Classify</button>
      </form><p role="status"></p></section>
      <script type="module">
      import {mountPlanClassification} from '/modules/pdf-estimate-ui.js';
      window.projects=mountPlanClassification(body=>new Promise(resolve=>{window.releaseClassification=()=>resolve({
        data:{items:body.lines.map(line=>({...line,category:'painting'}))}
      });}));
      window.projects([{id:'A',name:'A'},{id:'B',name:'B'}]);
      </script>`);
    await page.waitForFunction(()=>typeof window.projects==='function');
    await page.locator('#pdf').setInputFiles({name:'synthetic.pdf',mimeType:'application/pdf',buffer:fixture()});
    await page.locator('#analysePdf').click();
    const panel=page.locator('#pdfClassification');
    await panel.locator('select').selectOption('A');
    const line=panel.locator('[data-classification-lines] input');
    await line.check();
    await panel.locator('[name=consent]').check();
    await panel.getByRole('button',{name:'Classify'}).click();
    await page.waitForFunction(()=>typeof window.releaseClassification==='function');
    await page.evaluate(async()=>{window.projects([{id:'B',name:'B'}]);window.releaseClassification();
      await new Promise(requestAnimationFrame);});
    assert.equal(await line.count(),0);
    assert.equal(await panel.locator('[name=consent]').isChecked(),false);
    assert.equal((await panel.locator('[role=status]').textContent()).trim(),'');
    assert.equal(await panel.getByRole('button',{name:'Classify'}).isDisabled(),true);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('shipment form and an already visible invalid-PDF error translate without changing inputs', async () => {
  const browser=await launchBrowser();
  const flow=await openPage(browser,()=>undefined);
  try {
    const {page}=flow;
    await openPdfComponent(page);
    await page.evaluate(async()=>{
      document.body.insertAdjacentHTML('afterbegin',
        '<select data-app-language><option value="uk">UK</option><option value="en">EN</option><option value="ru">RU</option></select><div id="newShipments"></div>');
      const {mountAppLanguage}=await import('/modules/app-language.js');
      const {mountMaterialShipments}=await import('/modules/material-shipment-ui.js');
      mountAppLanguage({storage:null});
      globalThis.shipReads=0;
      mountMaterialShipments({
        from(){return {select(){return this},eq(){return this},order(){return this},async limit(){
          shipReads++;return {data:[{id:'QA',supplier_name:'Оригінал QA',delivery_on:'2026-11-23',priority:'urgent',status:'planned',revision:1}]};
        }};},
        async rpc(){shipReads++;return {data:[]};}
      },document.querySelector('#newShipments'),{project:'synthetic',request:'synthetic',canManage:true,isCurrent:()=>true});
    });
    await page.getByText('Доставка матеріалів',{exact:true}).click();
    const shipments=page.locator('#newShipments');
    await shipments.getByLabel('Постачальник',{exact:true}).fill('Чернетка постачальника');
    await shipments.getByLabel('Планова дата доставки').fill('2026-11-24');
    await shipments.getByLabel('Терміновість').selectOption('urgent');
    await page.locator('#pdf').setInputFiles({name:'bad.pdf',mimeType:'application/pdf',buffer:Buffer.from('synthetic invalid PDF')});
    await page.locator('#analysePdf').click();
    await page.locator('#pdfEstimateStatus').filter({hasText:'Невірний формат PDF.'}).waitFor();
    const before=await page.evaluate(()=>globalThis.shipReads);
    await page.locator('[data-app-language]').selectOption('en');
    assert.match(await shipments.innerText(),/Оригінал QA · 2026-11-23 · Urgent · Planned/);
    assert.equal(await shipments.getByLabel('Supplier',{exact:true}).inputValue(),'Чернетка постачальника');
    assert.equal(await shipments.getByLabel('Planned delivery date').inputValue(),'2026-11-24');
    assert.equal(await shipments.getByLabel('Priority').inputValue(),'urgent');
    assert.equal(await page.locator('#pdfEstimateStatus').textContent(),'Could not read the PDF. The file is not a valid PDF.');
    await page.locator('[data-app-language]').selectOption('ru');
    assert.equal(await page.locator('#pdfEstimateStatus').textContent(),'Не удалось прочитать PDF. Неверный формат PDF.');
    assert.equal(await page.evaluate(()=>globalThis.shipReads),before);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('a replacement PDF cannot discard reviewed estimate rows before a successful explicitly approved analysis',async()=>{
 const browser=await launchBrowser();
 const flow=await openPage(browser,()=>undefined);
 try{
   const {page}=flow;
   await openPdfComponent(page);
   const input=page.locator('#pdf'), analyse=page.locator('#analysePdf'), status=page.locator('#pdfEstimateStatus');
   await page.locator('#addPdfEstimateRow').click();
   const label=page.getByLabel('Назва · 1',{exact:true});
   await label.fill('Збережений вручну рядок');
   await page.getByLabel('Обсяг · 1',{exact:true}).fill('9.75');
   await page.getByLabel('Погодити позицію · 1',{exact:true}).check();
   await input.setInputFiles({name:'invalid.pdf',mimeType:'application/pdf',buffer:Buffer.from('not a PDF fixture')});
   await status.filter({hasText:'Новий PDF вибрано, але ще не застосовано.'}).waitFor();
   assert.match(await status.textContent(),/Показані рядки залишено з попередньої чернетки/u);
   await analyse.click();
   await status.filter({hasText:'Невірний формат PDF.'}).waitFor();
   assert.match(await status.textContent(),/Показані рядки залишено з попередньої чернетки/u);
   assert.equal(await label.count(),1);
   assert.equal(await label.inputValue(),'Збережений вручну рядок');
   assert.equal(await page.getByLabel('Обсяг · 1',{exact:true}).inputValue(),'9.75');
   assert.equal(await page.getByLabel('Погодити позицію · 1',{exact:true}).isChecked(),true);
   await input.setInputFiles({name:'candidate.pdf',mimeType:'application/pdf',buffer:fixture()});
   const dialog=page.waitForEvent('dialog');
   const clicking=analyse.click();
   const confirm=await dialog;
   assert.match(confirm.message(),/Замінити відкритий кошторис/);
   await confirm.dismiss();
   await clicking;
   await status.filter({hasText:'Попередній кошторис залишився без змін.'}).waitFor();
   assert.match(await status.textContent(),/Показані рядки залишено з попередньої чернетки/u);
   assert.equal(await label.inputValue(),'Збережений вручну рядок');
   flow.assertClean();
 }finally{await flow.context.close();await browser.close();}
});

test('a reference-only replacement PDF shows its source page without changing the draft or enabling AI', async () => {
  const browser=await launchBrowser();
  const flow=await openPage(browser,()=>undefined);
  try {
    const {page}=flow;
    await openPdfComponent(page,`
      <section id="pdfClassification"><form><select name="project"></select>
        <div data-classification-lines></div><input name="consent" type="checkbox"><button>Classify</button>
      </form><p role="status"></p></section>
      <script type="module">
      import {mountPlanClassification} from '/modules/pdf-estimate-ui.js';
      window.aiCalls=0;
      window.readEvents=0;
      document.querySelector('#pdf').addEventListener('sbuild:pdf-read',()=>window.readEvents++);
      mountPlanClassification(()=>{window.aiCalls++; throw Error('Unexpected AI call');})([{id:'A',name:'A'}]);
      window.referenceTestReady=true;
      </script>`);
    await page.waitForFunction(()=>window.referenceTestReady);
    await page.locator('#addPdfEstimateRow').click();
    const field=key=>page.getByLabel(key+' · 1',{exact:true});
    await field('Назва').fill('Збережений вручну рядок');
    await field('Обсяг').fill('9.75');
    await field('Погодити позицію').check();
    await page.locator('#pdf').setInputFiles({name:'notes.pdf',mimeType:'application/pdf',
      buffer:fixture(false,'Finish area reference only 18 m2')});
    await page.locator('#analysePdf').click();
    await page.locator('#pdfEstimateStatus').filter({hasText:'Однозначних обсягів не знайдено.'}).waitFor();
    assert.match(await page.locator('#pdfEstimateReferences').textContent(),/^С\. 1 · .*Finish area reference only 18 m2$/u);
    assert.equal(await field('Назва').count(),1);
    assert.equal(await field('Назва').inputValue(),'Збережений вручну рядок');
    assert.equal(await field('Обсяг').inputValue(),'9.75');
    assert.equal(await field('Погодити позицію').isChecked(),true);
    assert.equal(await page.locator('[data-classification-lines] input').count(),0);
    assert.equal(await page.locator('#pdfClassification button').isDisabled(),true);
    assert.deepEqual(await page.evaluate(()=>[window.readEvents,window.aiCalls]),[0,0]);
    assert.ok(!flow.seen.some(({method})=>['POST','PUT','PATCH','DELETE'].includes(method)));
    flow.assertClean();
  } finally { await flow.context.close(); await browser.close(); }
});

test('customer estimate PDF repeats table headings and keeps the subtotal with the last item across pages', {
  skip: process.env.BROWSER_TEST_INSPECT_PDF !== '1', timeout: 60000,
}, async () => {
  const {spawnSync} = require('node:child_process');
  const browser = await launchBrowser();
  let flow;
  try {
    flow = await openPage(browser, () => undefined);
    const {page} = flow;
    await openPdfComponent(page);
    const ids = Array.from({length: 80}, (_, i) => 'ITEM' + String(i + 1).padStart(3, '0'));
    const names = ids.map(id => id + ' Підготовка поверхні в зоні з довгою назвою та перевірка перед початком опоряджувальних робіт');
    const csv = ['Позиція;Одиниця;Обсяг;Тип', ...names.map(name => name + ';м²;2;Робота'),
      'UNAPPROVEDROW;м²;2;Робота'].join('\n');
    await page.locator('#estimateCsvFile').setInputFiles({name:'synthetic-print.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
    await page.locator('#readEstimateCsv').click();
    await page.locator('#pdfEstimateStatus').filter({hasText:'Імпортовано позицій: 81'}).waitFor();
    await page.locator('#pdfEstimateRows > tr').evaluateAll(rows => {
      for (const row of rows.slice(0, -1)) {
        for (const [field, value] of [['виконавця','987654321'], ['замовника','13']]) {
          const input = row.querySelector('input[aria-label^="Розцінка ' + field + '"]');
          input.value = value;
          input.dispatchEvent(new Event('input', {bubbles:true}));
        }
        row.querySelector('input[type="checkbox"]').click();
      }
    });
    const [preview] = await Promise.all([
      page.waitForEvent('popup'), page.locator('#printPdfCustomerEstimate').click(),
    ]);
    await preview.getByRole('heading', {name:'Кошторис замовника'}).waitFor();
    const pdf = await preview.pdf({format:'A4', printBackground:true});
    const extracted = spawnSync('pdftotext', ['-layout', '-', '-'], {input:pdf, encoding:'utf8', timeout:10000});
    assert.ifError(extracted.error);
    assert.equal(extracted.status, 0, extracted.stderr);
    const pages = extracted.stdout.split('\f').filter(text => text.trim());
    assert.ok(pages.length > 1, 'Expected a multipage PDF');
    const rowPattern = /\bITEM\d{3}\b/g;
    assert.deepEqual(pages.flatMap(text => text.match(rowPattern) || []), [...ids, ...ids], 'All rows must remain in order in details and quantity evidence');
    const detailPages = pages.filter(text => text.match(rowPattern) && /Кількість/u.test(text));
    const evidencePages = pages.filter(text => text.match(rowPattern) && /Сторінка/u.test(text));
    const pageSummary = pages.map((text, index) => {
      const rows = text.match(rowPattern) || [];
      const beforeRows = text.split(/\bITEM\d{3}\b/u, 1)[0];
      return { page:index + 1, rows:rows.length, first:rows[0], last:rows.at(-1),
        detail:/Кількість/u.test(beforeRows), detailPrefix:/Кільк/u.test(beforeRows),
        evidence:/Сторінка/u.test(beforeRows), evidencePrefix:/Сторін/u.test(beforeRows) };
    });
    assert.ok(detailPages.length > 1, 'Expected a repeated detail table heading: ' + JSON.stringify(pageSummary));
    assert.ok(evidencePages.length > 1, 'Expected a repeated quantity evidence heading: ' + JSON.stringify(pageSummary));
    assert.ok(pages.filter(text => text.match(rowPattern)).every(text => /Кількість|Сторінка/u.test(text)), 'Every page with a row needs a table heading');
    const subtotalPages = pages.filter(text => /Підсумок\s+розділу/u.test(text));
    assert.equal(subtotalPages.length, 1);
    assert.match(subtotalPages[0], /\bITEM080\b[\s\S]*?Підсумок\s+розділу\s*·\s*2080/u);
    assert.doesNotMatch(extracted.stdout.replace(/\s+/g, ''), /987654321|UNAPPROVEDROW|Розцінкавиконавця/u);
    flow.assertClean();
    const privateOutput = !process.env.CI && process.env.SBUILD_SYNTHETIC_ESTIMATE_PDF;
    if (privateOutput) await require('node:fs/promises').writeFile(privateOutput, pdf, {flag:'wx', mode:0o600});
  } finally {
    try { await flow?.context.close(); }
    finally { await browser.close(); }
  }
});

test('project dimensions to unapproved draft with page evidence and manual review (#165 #167 #335 #371)', async t => {
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const user = { id:'00000000-0000-4000-8000-000000000001', aud:'authenticated' };
  const project = { id:'00000000-0000-4000-8000-000000000010', name:'Reference', status:'active' };
  const calls = [];
  const flow = await openPage(browser, ({ method, pathname, body }) => {
    if (pathname === '/auth/v1/token') return { json:{ access_token:'mock-access', refresh_token:'mock-refresh', expires_in:3600, user } };
    if (pathname === '/auth/v1/user') return { json:user };
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) return { json:
      pathname.endsWith('/sbuild_profiles') ? [{full_name:'QA',role:'owner',active:true}] :
      pathname.endsWith('/sbuild_projects') ? [project] : [] };
    if (pathname === '/functions/v1/sbuild-plan-analysis') {
      calls.push(body);
      // Even an unexpected price or quantity in a classification must not edit a draft.
      return { json:{ items:body.lines.map((line,i) => ({ ...line, category:['painting','concrete'][i],
        quantity:999, customerRate:999, workerRate:999, approved:true })) } };
    }
  });
  const {page} = flow;
  await openEstimate(page);
  await page.locator('#pdf').setInputFiles(join(__dirname,'fixtures','project-dimensions.pdf'));
  await page.locator('#analysePdf').click();
  const rows = page.locator('#pdfEstimateRows > tr');
  await rows.nth(1).waitFor();
  const refs = await page.locator('#pdfEstimateReferences').textContent();
  assert.match(refs,/С\. 2 · Не вказано розмір \(ширина\).*Panel A/u);
  assert.match(refs,/С\. 2 · Одиниці суперечать заголовку \(ширина\).*Panel B/u);
  const panel = page.locator('#pdfClassification');
  await panel.locator('summary').click();
  await panel.locator('select').selectOption(project.id);
  const lines = [];
  for (const name of ['Painting','Concrete']) {
    const box = panel.getByLabel(new RegExp(name));
    await box.check();
    lines.push({page:1,text:await box.inputValue()});
  }
  assert.equal(calls.length,0);
  await panel.getByLabel(/Дозволяю передати/).check();
  await panel.getByRole('button',{name:'Класифікувати вибрані рядки'}).click();
  await panel.getByRole('status').filter({hasText:'бетонні роботи'}).waitFor();
  assert.match(await panel.getByRole('status').innerText(),/фарбування/u);
  assert.deepEqual(calls,[{projectId:project.id,lines}]);
  assert.equal(await rows.count(),2);
  const expected = [
    ['Painting','24','м²','4000 | 300 | 2'],
    ['Concrete','1','м³','2500 | 200 | 0.2 | 1'],
  ];
  for (const [i,[name,quantity,unit,dimensions]] of expected.entries()) {
    const row = rows.nth(i);
    assert.deepEqual(await row.locator('input:not([type=checkbox])').evaluateAll(inputs=>inputs.map(input=>input.value)),
      [name,quantity,unit,'','']);
    assert.equal(await row.getByRole('checkbox').isChecked(),false);
    const source = await row.innerText();
    assert.ok(source.includes('С. 1 ·') && source.includes(lines[i].text) && source.includes(dimensions),source);
  }
  await page.getByLabel('Обсяг · 1').fill('23');
  assert.equal(await page.getByLabel('Обсяг · 1').inputValue(),'23');
  assert.ok((await rows.first().innerText()).includes(lines[0].text));
  assert.equal(await rows.locator('input:checked').count(),0);
  assert.deepEqual(flow.seen.filter(r=>r.method !== 'GET' && !r.pathname.startsWith('/auth/')).map(r=>r.pathname),
    ['/functions/v1/sbuild-plan-analysis']);
  flow.assertClean();
  t.diagnostic('p1 Painting 24 m², Concrete 1 m³; p2 missing/conflicting width excluded; 2 sources, 0 prices, 0 approvals, 0 writes; manual edit retained source; mock classifier');
});

test('graphic plan to verified draft across zoom, rotation and missing scale', async t => {
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const user = { id:'00000000-0000-4000-8000-000000000001', aud:'authenticated' };
  const project = { id:'00000000-0000-4000-8000-000000000010', name:'Graphic plan', status:'active' };
  const saves = [];
  const flow = await openPage(browser, ({ method, pathname, body }) => {
    if (pathname === '/auth/v1/token') return { json:{ access_token:'mock-access', refresh_token:'mock-refresh', expires_in:3600, user } };
    if (pathname === '/auth/v1/user') return { json:user };
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) return { json:
      pathname.endsWith('/sbuild_profiles') ? [{full_name:'QA',role:'owner',active:true}] :
      pathname.endsWith('/sbuild_projects') ? [project] : [] };
    if (pathname.endsWith('/sbuild_list_estimate_imports') || pathname.endsWith('/sbuild_list_estimate_import_versions')) return {json:[]};
    if (pathname.endsWith('/sbuild_save_estimate_import')) {
      saves.push(body);
      return {json:{project_id:project.id,import_id:body.p_import_id,version:1}};
    }
  });
  const {page} = flow;
  await page.setViewportSize({width:1500,height:1400});
  await openEstimate(page);
  const draft = name => page.locator('#estimateImportPanel [data-estimate-'+name+']');
  await draft('project').selectOption(project.id);
  await draft('new').click();
  await page.getByText('Креслення та перегляд PDF',{exact:true}).click();
  await page.locator('#pdf').setInputFiles(join(__dirname,'fixtures','graphic-plan.pdf'));
  const panel = page.locator('#pdfMeasure');
  const field = key => panel.locator('[name='+key+']');
  const svg = page.locator('#drawingPagePreview svg');
  const rows = page.locator('#pdfEstimateRows > tr');
  const result = () => panel.getByRole('status').innerText();
  async function open(n) {
    await page.locator('#page').fill(String(n));
    await page.locator('#openPdf').click();
    await panel.locator('summary').click();
    await svg.waitFor();
    assert.match(await result(),/Немає масштабу/);
  }
  // Input coordinates are fixed fixture landmarks in top-left page space.
  // Use the displayed bounds independently of the application's PDF.js transforms.
  async function mark(points, rotated=false) {
    await svg.evaluate(el=>el.scrollIntoView({block:'center',inline:'center'}));
    const box = await svg.boundingBox();
    for(const [x,y] of points) {
      const [u,v] = rotated ? [1-y/240,x/320] : [x/320,y/240];
      await page.mouse.click(box.x+u*box.width,box.y+v*box.height);
    }
  }
  async function calibrate(rotated=false) {
    await mark([[40,40],[140,40]],rotated);
    await field('length').fill('5');
    await field('scale').click();
  }
  async function transfer(label,expected) {
    await field('label').fill(label);
    assert.equal(await result(),expected);
    assert.ok(await field('add').isDisabled());
    await field('verified').check();
    await field('add').click();
    t.diagnostic(label+' = '+expected);
  }
  const segment = [[40,80],[160,80]];
  const contour = [[40,120],[160,120],[160,200],[40,200]];
  await open(1);
  await calibrate();
  await mark(segment);
  await transfer('A','6 м.п.');
  await field('zoom').selectOption('1.5');
  await field('rotate').click();
  await field('mode').selectOption('area');
  await mark(contour,true);
  await transfer('B','24 м²');
  await field('mode').selectOption('volume');
  await mark(contour,true);
  await field('label').fill('C');
  await field('depth').fill('0.25');
  assert.ok(await field('verified').isDisabled());
  await field('depthOK').check();
  await field('verified').check();
  await field('depth').fill('0.5');
  assert.ok(await field('add').isDisabled());
  assert.ok(!await field('depthOK').isChecked());
  await field('depth').fill('0.25');
  await field('depthOK').check();
  await transfer('C','6 м³');
  await open(2);
  await calibrate(true);
  await mark(segment,true);
  await transfer('A rotated','6 м.п.');
  await field('mode').selectOption('area');
  await mark(contour,true);
  await transfer('B rotated','24 м²');
  await open(3);
  await mark(segment);
  await field('label').fill('No scale');
  assert.ok(await field('scale').isDisabled());
  assert.ok(await field('add').isDisabled());
  assert.match(await result(),/Немає масштабу/);
  assert.equal(await rows.count(),5);
  await page.getByText('Попередній кошторис із PDF',{exact:true}).click();
  const verified = rows.locator('[data-verified-measure]');
  const quantity = page.getByLabel('Обсяг · 1',{exact:true});
  await quantity.fill('7');
  assert.deepEqual(await verified.evaluateAll(list=>list.map(el=>el.checked)),[false,true,true,true,true]);
  await draft('title').fill('Graphic reference');
  await draft('save').click();
  await page.locator('#estimateImportPanel').getByText('Підтвердьте змінений вимір перед збереженням.').waitFor();
  assert.equal(saves.length,0);
  await quantity.fill('6');
  await verified.first().check();
  assert.equal(await rows.locator('input[aria-label^="Погодити"]:checked').count(),0);
  assert.deepEqual(await rows.locator('input[aria-label^="Розцінка"]').evaluateAll(list=>list.map(el=>el.value)),Array(10).fill(''));
  await draft('save').click();
  await page.getByText('Збережено версію 1.',{exact:true}).waitFor();
  assert.equal(saves.length,1);
  const sent = saves[0].p_rows;
  assert.deepEqual(sent.map(r=>[r.page,r.quantity,r.unit]),[[1,6,'м.п.'],[1,24,'м²'],[1,6,'м³'],[2,6,'м.п.'],[2,24,'м²']]);
  for(const [i,row] of sent.entries()){
    assert.ok(row.source.includes('graphic-plan.pdf · M'+row.page+'.'+[1,2,3,1,2][i]));
    assert.ok(row.source.includes('= 5 м'));
    assert.ok(row.source.includes('Сторони (м): 6'));
    assert.equal(row.basis.description,row.source);
  }
  assert.ok(sent[2].source.includes('Глибина: 0.25 м'));
  assert.ok(!flow.seen.some(r=>/approve|publish|plan-analysis/.test(r.pathname)));
  flow.assertClean();
  t.diagnostic('5 sourced rows, unscaled page and unconfirmed edit blocked, no prices or approvals');
});

test('versioned graphic mark survives fresh open only for the exact PDF', async t => {
  const browser = await launchBrowser();
  t.after(()=>browser.close());
  const {createHash} = require('node:crypto');
  const pdf = require('node:fs').readFileSync(join(__dirname,'fixtures','graphic-plan.pdf'));
  const hash = createHash('sha256').update(pdf).digest('hex');
  const user = {id:'00000000-0000-4000-8000-000000000001',aud:'authenticated'};
  const project = {id:'00000000-0000-4000-8000-000000000010',name:'Local',status:'active'};
  const id = '00000000-0000-4000-8000-000000000002';
  const legacy = {label:'Legacy',kind:'work',quantity:2,unit:'м',page:1,source:'Original page text',
    basis:{label:'Legacy',quantity:2,unit:'м',description:'Original basis'}};
  const versions = [{project_id:project.id,import_id:id,version:1,title:'Plan',rows:[legacy]}];
  let stale = false;
  const mock = ({method,pathname,body})=>{
    if (pathname==='/auth/v1/token') return {json:{access_token:'mock-access',refresh_token:'mock-refresh',expires_in:3600,user}};
    if (pathname==='/auth/v1/user') return {json:user};
    if (method==='GET' && pathname.startsWith('/rest/v1/')) return {json:
      pathname.endsWith('/sbuild_profiles') ? [{full_name:'Local',role:'owner',active:true}] :
      pathname.endsWith('/sbuild_projects') ? [project] : []};
    const latest = versions.at(-1);
    if (pathname.endsWith('/sbuild_list_estimate_imports')) return {json:[latest]};
    if (pathname.endsWith('/sbuild_list_estimate_import_versions')) return {json:versions};
    if (pathname.endsWith('/sbuild_get_estimate_import')) {
      const snapshot = structuredClone(versions[(body.p_version??latest.version)-1]);
      if (stale) snapshot.rows[1].measurement.binding.version = 1;
      return {json:snapshot};
    }
    if (pathname.endsWith('/sbuild_save_estimate_import')) {
      assert.equal(body.p_expected_version,latest.version);
      versions.push({...latest,version:latest.version+1,rows:body.p_rows});
      return {json:versions.at(-1)};
    }
  };
  async function load() {
    const flow = await openPage(browser,mock,{viewport:{width:1440,height:1320}});
    const {page} = flow;
    await openEstimate(page);
    const control = k=>page.locator('#estimateImportPanel [data-estimate-'+k+']');
    await control('project').selectOption(project.id);
    await control('import').selectOption(id);
    await control('open').click();
    await page.getByText('Відкрито версію '+versions.length+'.',{exact:true}).waitFor();
    await page.getByText('Креслення та перегляд PDF',{exact:true}).click();
    const show = async(buffer,name='plan.pdf',number=1)=>{
      await page.locator('#pdf').setInputFiles({name,mimeType:'application/pdf',buffer});
      await page.locator('#page').fill(String(number));
      await page.locator('#openPdf').click();
      await page.locator('#pdfMeasure summary').click();
      await page.locator('#drawingPagePreview svg').waitFor();
    };
    return {...flow,show,control};
  }

  const initial = await load();
  await initial.show(pdf);
  const field = name=>initial.page.locator('#pdfMeasure [name='+name+']');
  const svg = initial.page.locator('#drawingPagePreview svg');
  async function segment(y) {
    await svg.evaluate(el=>el.scrollIntoView({block:'center'}));
    const b = await svg.boundingBox();
    for(const x of [0.15,0.42]) await initial.page.mouse.click(b.x+x*b.width,b.y+y*b.height);
  }
  await segment(0.2);
  await field('length').fill('5');
  await field('scale').click();
  await segment(0.4);
  await field('label').fill('Persisted');
  await field('verified').check();
  await field('add').click();
  const geometry = await svg.locator('polyline[stroke="#087554"]').getAttribute('points');
  await initial.page.getByText('Попередній кошторис із PDF',{exact:true}).click();
  await initial.control('save').click();
  await initial.page.getByText('Збережено версію 2.',{exact:true}).waitFor();
  const [old,measured] = versions[1].rows;
  assert.deepEqual(old,legacy);
  const m = measured.measurement;
  assert.deepEqual(m.binding,{projectId:project.id,importId:id,version:2,row:2});
  assert.equal(m.pdfSha256,hash);
  assert.equal(m.page,1);
  assert.equal(m.scale.metres,5);
  assert.equal(m.scale.points.length,2);
  assert.equal(m.points.length,2);
  assert.equal(m.unit,'м.п.');
  assert.equal(m.verified,true);
  initial.assertClean();
  await initial.context.close();

  const fresh = await load();
  const {page} = fresh;
  const tag = page.locator('#drawingPagePreview svg text');
  assert.equal(await tag.count(),0);
  await fresh.show(Buffer.concat([pdf,Buffer.from('\n% different bytes\n')]));
  assert.equal(await tag.count(),0);
  await page.getByText(/Інший PDF або сторінка/).waitFor();
  await fresh.show(pdf,'renamed.pdf',2);
  assert.equal(await tag.count(),0);
  await fresh.show(pdf,'renamed.pdf');
  assert.equal(await tag.textContent(),m.id);
  assert.equal(await page.locator('#drawingPagePreview svg polyline').getAttribute('points'),geometry);
  await page.getByText('Попередній кошторис із PDF',{exact:true}).click();
  assert.ok(await page.locator('[data-verified-measure]').isChecked());
  await page.getByLabel('Обсяг · 2',{exact:true}).fill('9');
  assert.ok(!await page.locator('[data-verified-measure]').isChecked());
  assert.equal(await tag.count(),0);
  stale = true;
  await fresh.control('open').click();
  await page.getByText('Некоректна версія чернетки.',{exact:true}).waitFor();
  assert.equal(await page.getByLabel('Обсяг · 2',{exact:true}).inputValue(),'9');
  fresh.assertClean();
  t.diagnostic('PDF SHA-256 '+hash+'; legacy intact; v2 row 2 restored in fresh context; absent, different bytes, wrong page and stale binding rejected; edit invalidated mark');
});
