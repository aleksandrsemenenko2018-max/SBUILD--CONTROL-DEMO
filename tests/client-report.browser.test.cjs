const { sheetXml } = require('./spreadsheet-fixture.cjs');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { readFile } = require('node:fs/promises');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

const projectId = '00000000-0000-4000-8000-000000000001';
const approvedId = '00000000-0000-4000-8000-000000000010';
const draftId = '00000000-0000-4000-8000-000000000011';
const user = { id: projectId, email: 'owner@example.invalid', aud: 'authenticated', role: 'authenticated' };
const approved = {
  id: approvedId,
  zone_id: 'zone',
  status: 'owner_approved',
  description: '<strong>Оздоблення</strong>',
  client_rate: 125,
  worker_rate: 9999,
  quantity: 2,
  unit: 'м²',
  work_date: '2026-11-27'
};
const previewPath = projectId + '/' + approvedId + '/before.png';
const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC', 'base64');

function mock({ method, pathname, searchParams }, role = "owner") {
  if (method === 'POST' && pathname === '/auth/v1/token') {
    return { json: { access_token: 'test-token', refresh_token: 'test-refresh', expires_in: 3600, user } };
  }
  if (method !== 'GET') return;
  if (pathname.endsWith('/sbuild_client_operation_documents') || pathname.endsWith('/sbuild_client_operation_document_candidates')) {
    return { status: 404, json: { code: 'PGRST202', message: 'No typed document endpoint in this fixture' } };
  }
  if (pathname === '/auth/v1/user') return { json: user };
  if (pathname === '/rest/v1/sbuild_profiles') {
    return { json: [{ full_name: 'Test User', role, active: true }] };
  }
  if (pathname === '/rest/v1/sbuild_projects') return { json: [{ id: projectId, name: 'Тестовий об’єкт' }] };
  if (pathname === '/rest/v1/sbuild_client_report_snapshots') return { json: [{ report: {
    project: 'Тестовий об’єкт', period: { start: '2026-11-23', end: '2026-11-29' },
    groups: [['Поверх 2', [{ date: '2026-11-27', description: 'Збережений монтаж', quantity: '2', unit: 'м²', subtotal: 25000, worker_rate: 9999 }]]],
    knownTotal: 25000, unpricedCount: 0
  } }] };
  if (pathname === '/rest/v1/sbuild_work_reports') {
    assert.doesNotMatch(searchParams.get('select') ?? '', /client_rate/);
    return { json: [] };
  }
  if (pathname === '/rest/v1/rpc/sbuild_client_price_review') return {json:{reviewedPrices:[{id:approvedId,rate:approved.client_rate,quantity:2}],pending:[]}};
  if (pathname === '/rest/v1/rpc/sbuild_owner_work_report_rates') {
    assert.equal(role,'owner');
    if (searchParams.has('p_start')) {
      return { json: [approved, { ...approved, id: draftId, status: 'submitted', description: 'PRIVATE DRAFT' }] };
    }
    return { json: [{ ...approved, worker_rate: 50 }] };
  }
  if (pathname === '/rest/v1/sbuild_zones') return { json: [{ id: 'zone', name: 'Поверх 2', parent_id: null }] };
  if (pathname === '/rest/v1/sbuild_work_photos') {
    return { json: [
      { report_id: approvedId, stage: 'before', storage_path: previewPath, note: 'PRIVATE PHOTO NOTE' },
      { report_id: approvedId, stage: 'after', storage_path: projectId + '/' + approvedId + '/after.png' },
      { report_id: draftId, stage: 'before', storage_path: projectId + '/' + draftId + '/draft.png' },
      { report_id: approvedId, stage: 'after', storage_path: 'https://example.invalid/private.png' }
    ] };
  }
  if (pathname === '/storage/v1/object/sbuild-work-photos/' + previewPath) {
    return { contentType: 'image/png', body: image };
  }
  if (pathname === '/rest/v1/rpc/sbuild_owner_expense_summary') {
    assert.equal(searchParams.get('p_include_items'), 'false');
    return { json: { total_amount: 25, items: [] } };
  }
  if (pathname === '/rest/v1/sbuild_weekly_payouts') return { json: [{ amount: 25, status: 'planned' }, { amount: 75, status: 'paid' }] };
  if (pathname === '/rest/v1/sbuild_expenses') return { json: [{ description: 'PRIVATE EXPENSE', amount: 9999 }] };
  if (pathname.startsWith('/rest/v1/')) return { json: [] };
}

async function signIn(page) {
  await page.goto(siteOrigin + '/app.html');
  await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
  await page.locator('#email').fill(user.email);
  await page.locator('#password').fill('fake-password');
  await page.locator('#login button').first().click();
  await page.locator('#identity').filter({ hasText: 'Test User' }).waitFor({ state: 'attached' });
}

test('prints only approved client work and explicitly selected photos', async () => {
  const browser = await launchBrowser();
  try {
    const { page, seen, assertClean } = await openPage(browser, mock);
    await signIn(page);

    await page.locator('[data-tab="reports"]').click();
    await page.locator('#sbuildPhotos > summary').click();
    await page.locator('#photoProject option').filter({ hasText: 'Тестовий об’єкт' }).waitFor({ state: 'attached' });
    await page.locator('#clientWeek').fill('2026-11-23');
    await page.locator('#clientReportBuild').click();
    await page.locator('#clientReportPhotos button').filter({ hasText: 'До початку' }).click();
    const toggle = page.getByRole('checkbox', { name: /Додати фото до звіту.*До початку/ });
    await toggle.waitFor();
    assert.equal(await page.locator('#clientReportResult img').count(), 0);
    await toggle.check();

    const newPage = page.waitForEvent('popup');
    await page.locator('#clientReportPrint').click();
    const preview = await newPage;
    await preview.locator("img").waitFor({ timeout: 5000 });
    const report = await preview.locator('body').innerText();
    assert.match(report, /Поверх 2/);
    assert.match(report, /<strong>Оздоблення<\/strong>/);
    assert.match(report, /250/);
    assert.doesNotMatch(report, /PRIVATE|9999|Налаштування Telegram/);
    assert.equal(await preview.locator('strong strong').count(), 0);
    assert.equal(await preview.locator('img').count(), 1);
    await preview.waitForFunction(() => document.images[0].naturalWidth === 1);
    const pdf = await preview.pdf({ format: 'A4' });
    assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
    if (process.env.BROWSER_TEST_INSPECT_PDF === '1') {
      const text = spawnSync('pdftotext', ['-layout', '-', '-'], { input: pdf, encoding: 'utf8' });
      assert.equal(text.status, 0, text.error?.message || text.stderr);
      const documentText = text.stdout.replace(/\s+/gu, ' ');
      assert.match(documentText, /Поверх 2/);
      assert.match(documentText, /Оздоблення/);
      assert.match(documentText, /250[,.]00/);
      assert.doesNotMatch(documentText, /PRIVATE|9999/);
      const images = spawnSync('pdfimages', ['-list', '-'], { input: pdf, encoding: 'utf8' });
      assert.equal(images.status, 0, images.error?.message || images.stderr);
      assert.equal(images.stdout.split('\n').filter(row => /^\s*\d+\s+\d+\s+image\b/u.test(row)).length, 1);
    }
    await preview.close();
    const download = page.waitForEvent('download');
    await page.locator('#clientReportCsv').click();
    const csv = await download;
    assert.equal(csv.suggestedFilename(), 'sbuild-zvit-2026-11-23.csv');
    const contents = await readFile(await csv.path(), 'utf8');
    assert.match(contents, /<strong>Оздоблення<\/strong>.*250\.00/);
    assert.doesNotMatch(contents, /PRIVATE|9999|before\.png/);
    const excel = page.waitForEvent('download');
    await page.locator('#clientReportXlsx').click();
    const workbook = await excel;
    assert.equal(workbook.suggestedFilename(), 'sbuild-zvit-2026-11-23.xlsx');
    const sheet = await sheetXml(workbook);
    assert.match(sheet, /&lt;strong&gt;Оздоблення&lt;\/strong&gt;/);
    assert.match(sheet, /<c r="I2"><v>250<\/v><\/c>/);
    assert.match(sheet, /<c r="J3"><f>ROUND\(SUM\(I2:I2\),2\)<\/f><v>250<\/v><\/c>/);
    assert.match(sheet, /<c r="J4"><f>ROUND\(SUM\(I2:I3\),2\)<\/f><v>250<\/v><\/c>/);
    assert.doesNotMatch(sheet, /PRIVATE|9999|before\.png/);

    assert.ok(!seen.some(item => item.pathname === '/rest/v1/sbuild_expenses'));
    assert.equal(seen.filter(item => item.pathname.startsWith('/storage/v1/')).length, 1);
    await page.locator('#clientWeek').fill('2026-11-24');
    assert.ok(await page.locator('#clientReportPrint').isDisabled());
    assert.equal(await page.locator('#clientReportResult h1').count(), 0);
    await page.locator('#clientReportSnapshot').click();
    assert.match(await page.locator('#clientReportStatus').innerText(), /понеділок/);
    assert.ok(!seen.some(item => item.pathname.endsWith('/sbuild_client_report_snapshots')));
    await page.locator('#clientWeek').fill('2026-11-23');
    await page.locator('#clientReportSnapshot').click();
    await page.locator('#clientReportResult').filter({ hasText: 'Збережений монтаж' }).waitFor();
    assert.doesNotMatch(await page.locator('#clientReportResult').innerText(), /9999/);
    assert.equal(await page.locator('#clientReportResult img').count(), 0);

    assertClean();
  } finally {
    await browser.close();
  }
});

test('shows private finance summary only for an active owner', async () => {
  const browser = await launchBrowser();
  try {
    const owner = await openPage(browser, mock);
    await signIn(owner.page);
    await owner.page.locator('[data-open="finance"]').click();
    const finance = owner.page.locator('#controlFinance');
    await finance.filter({ hasText: /Попередня маржа: 125,00/ }).waitFor();
    assert.match(await finance.innerText(), /Заплановані виплати: 25,00/);
    assert.match(await finance.innerText(), /Позначено виплаченим: 75,00/);
    owner.assertClean();

    const worker = await openPage(browser, args => mock(args, 'worker'));
    await signIn(worker.page);
    await worker.page.locator('[data-tab="reports"]').click();
    await worker.page.locator('#sbuildControlAnalytics > summary').click();
    await worker.page.locator('#controlMaterial').filter({ hasText: 'Ліміти матеріалів не встановлено.' }).waitFor();
    assert.ok(await worker.page.locator('#controlFinanceSection').isHidden());
    assert.ok(!worker.seen.some(({ pathname }) =>
      pathname === '/rest/v1/sbuild_weekly_payouts' || pathname === '/rest/v1/rpc/sbuild_owner_expense_summary' ||
      pathname === '/rest/v1/rpc/sbuild_owner_work_report_rates'));
    worker.assertClean();
  } finally {
    await browser.close();
  }
});

test('requires an explicit approval and exports a charges-only weekly report', async () => {
  const browser = await launchBrowser();
  const approvedCharges = [];
  try {
    const { page, seen, assertClean } = await openPage(browser, request => {
      const { method, pathname, body, searchParams } = request;
      if (pathname === '/rest/v1/sbuild_client_report_charges') {
        if (method === 'POST') {
          approvedCharges.push({ ...body, purchase_price: 9999 });
          return { status: 204 };
        }
        if (method === 'GET') return { json: approvedCharges };
      }
      if (pathname === '/rest/v1/rpc/sbuild_revoke_client_report_charge' && method === 'POST') {
        const index = approvedCharges.findIndex(item => item.id === body.p_id);
        assert.notEqual(index, -1);
        approvedCharges.splice(index, 1);
        return { status: 204 };
      }
      if (pathname === '/rest/v1/rpc/sbuild_owner_work_report_rates' && searchParams.has('p_start')) return { json: [] };
      return mock(request);
    });
    await signIn(page);
    await page.locator('[data-tab="reports"]').click();
    await page.locator('#sbuildPhotos > summary').click();
    await page.locator('#photoProject option').filter({ hasText: 'Тестовий об’єкт' }).waitFor({ state: 'attached' });
    await page.locator('#clientWeek').fill('2026-11-23');
    await page.locator('#clientReportCharges > summary').click();
    const form = page.locator('#clientReportChargeForm');
    await form.locator('[name="description"]').fill('Погоджена фарба');
    await form.locator('[name="amount"]').fill('42,37');
    const submit = form.getByRole('button');
    await submit.click();
    assert.equal(approvedCharges.length, 0);
    await form.getByRole('checkbox').check();
    await submit.click();
    const report = page.locator('#clientReportResult').filter({ hasText: 'Погоджена фарба' });
    await report.waitFor();
    assert.match(await report.innerText(), /Матеріали.*42,37/);
    assert.equal(approvedCharges[0].amount_cents, 4237);
    assert.equal(approvedCharges[0].charge_date, '2026-11-23');
    const download = page.waitForEvent('download');
    await page.locator('#clientReportCsv').click();
    const csv = await download;
    const contents = await readFile(await csv.path(), 'utf8');
    assert.match(contents, /Погоджена фарба.*42\.37/);
    assert.doesNotMatch(contents, /9999|purchase_price/);
    assert.ok(!seen.some(({ pathname }) => pathname.includes('sbuild_expenses') || pathname.includes('inventory')));
    assert.equal(seen.find(({ pathname, method }) =>
      pathname === '/rest/v1/sbuild_client_report_charges' && method === 'POST').body.description, 'Погоджена фарба');

    const popup = page.waitForEvent('popup');
    await page.locator('#clientReportPrint').click();
    const preview = await popup;
    await preview.getByText(/Матеріали · Погоджена фарба · 42,37/).waitFor();
    assert.doesNotMatch(await preview.locator('body').innerText(), /9999|purchase_price/);
    await preview.close();

    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: 'Скасувати погодження' }).click();
    await report.waitFor({ state: 'hidden' });
    assert.equal(approvedCharges.length, 0);
    await page.waitForFunction(() => document.getElementById('clientReportCsv').disabled);
    assertClean();
  } finally {
    await browser.close();
  }
});

test('embeds only a reviewed and explicitly reapproved receipt raster without original metadata', async () => {
  const browser = await launchBrowser();
  const receiptPath = projectId + '/owner-receipt.png';
  const original = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACAAAAAYCAIAAAAUMWhjAAAAH3RFWHRzZWNyZXQAUFJJVkFURV9SRUNFSVBUX01FVEFEQVRBKNlkCwAAACZJREFUeJztzTEBAAAIwzDAv+dhAr5UQNNJ6rN5vQMAAAAAAACctQu6Ay1eSwf9AAAAAElFTkSuQmCC', 'base64');
  const receiptDownloads = [];
  const flow = await openPage(browser, args => {
    if (args.pathname.endsWith('/rpc/sbuild_client_report_receipt_candidates')) {
      assert.equal(args.method, 'GET');
      assert.equal(args.searchParams.get('p_project_id'), projectId);
      assert.equal(args.searchParams.get('p_start'), '2026-11-23');
      return { json: [
        { receipt_id: 'one', receipt_date: '2026-11-27', storage_path: receiptPath },
        { receipt_id: 'external', receipt_date: '2026-11-27', storage_path: 'https://example.invalid/receipt.png' },
      ] };
    }
    if (args.pathname.startsWith('/storage/v1/object/sbuild-receipts/')) {
      assert.equal(args.pathname, '/storage/v1/object/sbuild-receipts/' + receiptPath);
      assert.equal(args.authorization, 'Bearer test-token');
      receiptDownloads.push(args.pathname);
      return { body: original, contentType: 'image/png' };
    }
    return mock(args);
  });
  try {
    const { page } = flow;
    await signIn(page);
    await page.locator('[data-tab="reports"]').click();
    await page.locator('#sbuildPhotos > summary').click();
    await page.locator('#photoProject option').filter({ hasText: 'Тестовий об’єкт' }).waitFor({ state: 'attached' });
    await page.locator('#clientWeek').fill('2026-11-23');
    await page.locator('#clientReportBuild').click();
    const panel = page.locator('#clientReportReceipts');
    await panel.locator('summary').click();
    const picture = panel.getByRole('button', { name: /Переглянути чек/ });
    await picture.waitFor();
    assert.equal(await picture.count(), 1);
    assert.equal(receiptDownloads.length, 0);
    await picture.click();
    const confirmation = panel.getByRole('checkbox', { name: /Погоджую це зображення/ });
    await confirmation.waitFor();
    const result = page.locator('#clientReportResult img');
    assert.equal(await result.count(), 0);
    await confirmation.check();
    await result.waitFor();

    const canvas = panel.locator('canvas');
    const bounds = await canvas.boundingBox();
    await page.mouse.move(bounds.x + 2, bounds.y + 2);
    await page.mouse.down();
    await page.mouse.move(bounds.x + 14, bounds.y + 14);
    await page.mouse.up();
    assert.equal(await confirmation.isChecked(), false);
    assert.equal(await result.count(), 0);
    await confirmation.check();
    await result.waitFor();
    const pixels = await result.evaluate(async img => {
      await img.decode();
      const blob = await (await fetch(img.src)).blob();
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      return {
        bytes: await blob.text(), hidden: [...ctx.getImageData(5, 5, 1, 1).data],
        visible: [...ctx.getImageData(20, 16, 1, 1).data],
      };
    });
    assert.deepEqual(pixels.hidden, [0,0,0,255]);
    assert.deepEqual(pixels.visible, [255,255,255,255]);
    assert.doesNotMatch(pixels.bytes, /PRIVATE_RECEIPT_METADATA/);
    assert.equal(receiptDownloads.length, 1);

    const opened = page.waitForEvent('popup');
    await page.locator('#clientReportPrint').click();
    const preview = await opened;
    await preview.getByRole('heading', { name: 'Погоджені зображення чеків' }).waitFor();
    assert.equal(await preview.locator('img[alt^="Чек"]').count(), 1);
    assert.doesNotMatch(await preview.locator('body').innerText(), /owner-receipt.png|PRIVATE_RECEIPT_METADATA/);
    assert.equal((await preview.pdf({ format: 'A4' })).subarray(0, 4).toString(), '%PDF');
    await preview.close();
    const downloaded = page.waitForEvent('download');
    await page.locator('#clientReportCsv').click();
    const csv = await downloaded;
    assert.doesNotMatch(await readFile(await csv.path(), 'utf8'), /Чек|blob:|owner-receipt/);
    await page.locator('#clientWeek').fill('2026-11-30');
    assert.equal(await result.count(), 0);
    assert.equal(await panel.isVisible(), false);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('cancels a pending print when a reviewed work photo is deselected', async () => {
  const browser = await launchBrowser();
  const flow = await openPage(browser, mock);
  try {
    const { page } = flow;
    await page.addInitScript(() => {
      const open = window.open;
      window.open = (...args) => {
        const preview = open(...args);
        if (!preview) return preview;
        preview.HTMLImageElement.prototype.decode = () => new Promise(resolve => {
          window.resumeReportPrint = resolve;
        });
        preview.print = () => { window.reportWasPrinted = true; };
        return preview;
      };
    });
    await signIn(page);
    await page.locator('[data-tab="reports"]').click();
    await page.locator('#sbuildPhotos > summary').click();
    await page.locator('#photoProject option').filter({ hasText: 'Тестовий об’єкт' }).waitFor({ state: 'attached' });
    await page.locator('#clientWeek').fill('2026-11-23');
    await page.locator('#clientReportBuild').click();
    await page.locator('#clientReportPhotos button').filter({ hasText: 'До початку' }).click();
    const approvedPhoto = page.getByRole('checkbox', { name: /Додати фото до звіту.*До початку/ });
    await approvedPhoto.check();

    const opened = page.waitForEvent('popup');
    await page.locator('#clientReportPrint').click();
    const preview = await opened;
    await page.waitForFunction(() => typeof window.resumeReportPrint === 'function');
    await approvedPhoto.uncheck();
    const closed = preview.waitForEvent('close');
    await page.evaluate(() => window.resumeReportPrint());
    await closed;
    assert.equal(await page.evaluate(() => window.reportWasPrinted), undefined);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('refuses to print a report with a stalled selected attachment', async () => {
  const browser = await launchBrowser();
  const flow = await openPage(browser, mock);
  try {
    const { page } = flow;
    await page.addInitScript(() => {
      const open = window.open;
      const setTimeout = window.setTimeout;
      window.setTimeout = (fn, delay, ...args) => setTimeout(fn, delay === 10000 ? 30 : delay, ...args);
      window.open = (...args) => {
        const preview = open(...args);
        if (!preview) return preview;
        preview.HTMLImageElement.prototype.decode = () => new Promise(resolve => {
          window.resumeReportPrint = resolve;
        });
        preview.print = () => { window.reportWasPrinted = true; };
        return preview;
      };
    });
    await signIn(page);
    await page.locator('[data-tab="reports"]').click();
    await page.locator('#sbuildPhotos > summary').click();
    await page.locator('#photoProject option').filter({ hasText: 'Тестовий об’єкт' }).waitFor({ state: 'attached' });
    await page.locator('#clientWeek').fill('2026-11-23');
    await page.locator('#clientReportBuild').click();
    await page.locator('#clientReportPhotos button').filter({ hasText: 'До початку' }).click();
    const approvedPhoto = page.getByRole('checkbox', { name: /Додати фото до звіту.*До початку/ });
    await approvedPhoto.check();

    const opened = page.waitForEvent('popup');
    await page.locator('#clientReportPrint').click();
    const preview = await opened;
    await page.waitForFunction(() => typeof window.resumeReportPrint === 'function');
    await page.getByText('Не вдалося завантажити всі вибрані вкладення. Звіт не надруковано. Спробуйте ще раз.', { exact: true }).waitFor({ timeout: 4000 });
    assert.equal(preview.isClosed(), true);
    assert.equal(await approvedPhoto.isChecked(), true);
    assert.equal(await page.evaluate(() => window.reportWasPrinted), undefined);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('keeps two measured parts of one wall and their selected photos on their own report rows', async () => {
  const browser = await launchBrowser();
  const east = {
    ...approved, description: 'Схід стіни A1 · 2,5 м × 3 м', quantity: 7.5,
    worker_id: '00000000-0000-4000-8000-000000000121', worker_rate: 817,
  };
  const west = {
    ...east, id: '00000000-0000-4000-8000-000000000013',
    description: 'Захід стіни A1 · 1 м × 3 м', quantity: 3,
    worker_id: '00000000-0000-4000-8000-000000000122', worker_rate: 928,
  };
  const missingEvidence = { ...west, id: draftId, status: 'foreman_approved', description: 'Очікує фото прихованих робіт' };
  const photo = (row, stage, filename) => ({
    report_id: row.id, stage, storage_path: projectId + '/' + row.id + '/' + filename,
  });
  const eastPhoto = photo(east, 'hidden_before_close', 'east.png');
  const westPhoto = photo(west, 'after', 'west.png');
  const unselected = photo(west, 'before', 'unselected.png');
  const draftPhoto = photo(missingEvidence, 'after', 'unapproved.png');
  const downloads = [];
  const flow = await openPage(browser, request => {
    const { pathname, searchParams } = request;
    if (pathname.endsWith('/sbuild_owner_work_report_rates') && searchParams.has('p_start')) {
      return { json: [east, west, missingEvidence] };
    }
    if (pathname.endsWith('/sbuild_work_photos') && searchParams.has('report_id')) {
      const ids = searchParams.get('report_id');
      assert.ok(ids.includes(east.id) && ids.includes(west.id));
      assert.ok(!ids.includes(missingEvidence.id));
      return { json: [eastPhoto, westPhoto, unselected, draftPhoto] };
    }
    if ([eastPhoto, westPhoto].some(item => pathname.endsWith('/' + item.storage_path))) {
      downloads.push(pathname.split('/').at(-1));
      return { contentType: 'image/png', body: image };
    }
    return mock(request);
  });

  try {
    const { page } = flow;
    await signIn(page);
    await page.locator('[data-tab="reports"]').click();
    await page.locator('#sbuildPhotos > summary').click();
    await page.locator('#photoProject option').filter({ hasText: 'Тестовий об’єкт' }).waitFor({ state: 'attached' });
    await page.locator('#clientWeek').fill('2026-11-23');
    await page.locator('#clientReportBuild').click();
    const photos = page.locator('#clientReportPhotos');
    await photos.getByRole('button', { name: /Схід стіни A1/ }).click();
    await photos.getByRole('checkbox', { name: /Схід стіни A1/ }).check();
    await photos.getByRole('button', { name: /Захід стіни A1.*Після/ }).click();
    await photos.getByRole('checkbox', { name: /Захід стіни A1.*Після/ }).check();
    assert.equal(await photos.getByRole('button', { name: /Очікує фото/ }).count(), 0);

    const popup = page.waitForEvent('popup');
    await page.locator('#clientReportPrint').click();
    const report = await popup;
    try {
      for (const row of [east, west]) {
        const article = report.locator('.client-print-works tbody tr').filter({ hasText: row.description });
        await article.locator('img').waitFor();
        assert.equal(await article.locator('img').count(), 1);
        assert.equal(await article.locator('img').getAttribute('alt'), row === east
          ? 'Прихована робота перед закриттям'
          : 'Після завершення');
        assert.match(await article.innerText(), new RegExp(row.quantity === 7.5 ? '7[,.]5 м²' : '3 м²'));
      }
      const contents = await report.locator('body').innerText();
      assert.doesNotMatch(contents, /Очікує фото|817|928|00000000012[12]/);
      assert.equal(await report.locator('img').count(), 2);
      assert.deepEqual(downloads.sort(), ['east.png', 'west.png']);
    } finally {
      await report.close();
    }
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('exports one published 100 m² operation with a frozen charge and receipt', async () => {
  const browser = await launchBrowser();
  const queries = [];
  const label = 'Готова стіна A1 · 10 м × 10 м';
  const chargeId = '00000000-0000-4000-8000-000000000075';
  const receiptId = '00000000-0000-4000-8000-000000000076';
  const receiptPath = projectId + '/original.png';
  const writes = [];
  const plan = [];
  const paymentId = '00000000-0000-4000-8000-000000000222';
  let attachedPayment = false;
  const photoPath = projectId + '/' + draftId + '/wall.png';
  const flow = await openPage(browser, request => {
    const { pathname, searchParams, body } = request;
    if (pathname.endsWith('/sbuild_client_operations_for_review')) return { json: [
      { operation_id: approvedId, description: label, reviewed_at: '2026-11-27T10:00:00Z', published_at: null },
      { operation_id: draftId, description: 'PRIVATE unreviewed', reviewed_at: null, published_at: null },
    ] };
    if (pathname.endsWith('/sbuild_client_operation_document_candidates')) return { json: [
      { receipt_id: receiptId, receipt_date: '2026-11-27', storage_path: receiptPath, document_type: 'delivery_note' },
    ] };
    if (pathname.endsWith('/' + receiptPath)) return { contentType: 'image/png', body: image };
    if (pathname.endsWith('/sbuild_publish_client_operation_v2')) {
      writes.push(body);
      assert.equal(body.operation, approvedId);
      assert.equal(body.p_work_type, 'Оздоблення');
      assert.deepEqual(body.charge_ids, [chargeId]);
      assert.equal(body.p_receipts[0].receipt_id, receiptId);
      assert.match(body.p_receipts[0].image_base64, /^iVBORw0KGgo/);
      return { json: writes.length === 1 };
    }
    if (pathname.endsWith('/sbuild_client_report_foreign_payments')) {
      assert.ok(attachedPayment);
      assert.equal(searchParams.get('p_project_id'),projectId);
      assert.equal(searchParams.get('p_start'),'2026-11-23');
      assert.equal(searchParams.get('p_end'),'2026-11-29');
      return {json:[{paid_on:'2026-11-30',currency:'USD',original_minor:'200',booked_uah_cents:'8500'}]};
    }
    if (pathname.endsWith('/sbuild_client_report_payments')) {
      return { json: attachedPayment ? [{ payment_id: paymentId, occurred_on: '2026-11-30', amount_cents: '8500' }] : [] };
    }
    if (pathname.endsWith('/sbuild_project_finance_history') && searchParams.get('kind') === 'eq.customer_payment') {
      return { json: [{ id: paymentId, occurred_on: '2026-11-30', description: 'Оплата клієнта', amount_cents: '8500' }] };
    }
    if (pathname.endsWith('/sbuild_confirm_client_report_payment')) {
      assert.deepEqual(body, { p_project_id: projectId, p_start: '2026-11-23', p_end: '2026-11-29',
        p_payment_id: paymentId, p_confirm: true });
      attachedPayment = true;
      return { json: paymentId };
    }
    if (pathname.endsWith('/sbuild_client_report_financial_balance')) {
      assert.equal(searchParams.get('project'), projectId);
      return { json: { charged_cents: '1251051', paid_cents: '100000', advance_cents: '50000', refunded_cents: '0' } };
    }
    if (pathname.endsWith('/sbuild_publish_client_purchase_plan')) {
      assert.equal(body.project, projectId);
      assert.equal(body.end_day, '2026-11-29');
      assert.deepEqual(body.p_items, [{ description: 'Ґрунтовка', quantity: '3.5', unit: 'л', planned_on: null }]);
      plan.push(...body.p_items);
      return { json: true };
    }
    if (pathname.endsWith('/sbuild_client_purchase_plan')) {
      return { json: searchParams.get('start_day') === '2026-11-23' ? plan : [] };
    }
    if (pathname.endsWith('/sbuild_client_operation_cutover')) {
      assert.equal(searchParams.get('project'), projectId);
      return { json: '2026-11-23' };
    }
    if (pathname.endsWith('/sbuild_client_operation_headings')) return { json: [
      { operation_id: approvedId, project_name: 'Первинна назва об’єкта', zone_label: 'Первинна зона A1' },
    ] };
    if (pathname.endsWith('/sbuild_client_operation_work_types')) return { json: [
      { operation_id: approvedId, work_type: 'Оздоблення' },
    ] };
    if (pathname.endsWith('/sbuild_client_operation_dimensions')) return { json: [
      { operation_id: approvedId, floor_id: 'floor', floor_label: 'Первинний поверх',
        room_id: 'room', room_label: 'Первинне приміщення' },
    ] };
    if (pathname.endsWith('/sbuild_client_operation_lines')) {
      assert.equal(searchParams.get('project'), projectId);
      const start = searchParams.get('start_day');
      const end = searchParams.get('end_day');
      queries.push([start, end]);
      return { json: start === '2026-11-23' && end === '2026-11-29' ? [{
        operation_id: approvedId, zone_id: 'zone', description: label,
        quantity: 100, unit: 'м²', subtotal: 1250001,
      }] : [] };
    }
    if (/\/sbuild_client_operation_charge(?:_details|s)$/.test(pathname)) {
      return { json: searchParams.get('start_day') === '2026-11-23' && searchParams.get('end_day') === '2026-11-29' ? [{
        operation_id: approvedId, charge_date: '2026-11-27', kind: 'other', description: 'Погоджена доплата',
        subtotal: '1050',
      }] : [] };
    }
    if (pathname.endsWith('/sbuild_client_operation_documents')) {
      return { json: searchParams.get('start_day') === '2026-11-23' && searchParams.get('end_day') === '2026-11-29' ? [{
        operation_id: approvedId, receipt_date: '2026-11-27', image_base64: image.toString('base64'), document_type: 'delivery_note',
      }] : [] };
    }
    if (pathname.endsWith('/sbuild_client_report_charges')) {
      assert.equal(writes.length, 0, 'Only the publication preparation may read live charges');
      return { json: [{ id: chargeId, charge_date: '2026-11-27', kind: 'other', description: 'Погоджена доплата', amount_cents: 1050 }] };
    }
    if (pathname.endsWith('/sbuild_client_report_receipt_candidates')) {
      throw new Error('Published reports must not read legacy live items');
    }
    if (pathname.endsWith('/sbuild_client_operation_photos')) {
      assert.equal(searchParams.get('project'), projectId);
      return { json: [
        { operation_id: approvedId, report_id: draftId, stage: 'after', storage_path: photoPath },
        { operation_id: 'not-published', report_id: draftId, stage: 'before', storage_path: photoPath },
      ] };
    }
    if (pathname.endsWith('/' + photoPath)) return { contentType: 'image/png', body: image };
    if (pathname.endsWith('/sbuild_owner_work_report_rates') && searchParams.has('p_start')) {
      throw new Error('The published period must not read legacy work rates');
    }
    return mock(request);
  });
  try {
    const { page } = flow;
    await signIn(page);
    await page.locator('[data-tab="reports"]').click();
    await page.locator('#sbuildPhotos > summary').click();
    await page.locator('#photoProject option').filter({ hasText: 'Тестовий об’єкт' }).waitFor({ state: 'attached' });
    await page.locator('#clientWeek').fill('2026-11-23');
    const build = page.locator('#clientReportBuild');
    const preview = page.locator('#clientReportResult');
    const publication = page.locator('#clientOperationPublication');
    await publication.locator(':scope > summary').click();
    await publication.locator('[data-publication-load]').click();
    await publication.locator('select').selectOption(approvedId);
    await publication.getByLabel('Вид роботи для клієнта').fill('Оздоблення');
    assert.equal(await publication.locator('option').filter({ hasText: /PRIVATE/ }).count(), 0);
    await publication.getByRole('checkbox', { name: /Погоджена доплата/ }).check();
    const chooser = publication.locator('[data-publication-receipts]');
    await chooser.locator('summary').click();
    await chooser.getByRole('button', { name: /Переглянути накладну/ }).click();
    await chooser.getByRole('checkbox', { name: /Погоджую це зображення/ }).check();
    await chooser.getByText('Зображення додано до PDF.').waitFor();
    await publication.locator('[data-publication-submit]').click();
    await preview.getByText(label, { exact: true }).waitFor();
    await preview.getByRole('heading', { name: 'Роботи за поверхами' }).waitFor();
    await preview.getByRole('heading', { name: 'Роботи за видами' }).waitFor();
    await preview.getByText(/Первинний поверх \/ Первинне приміщення · 12[\s\u00a0]+500,01/u).waitFor();
    assert.equal(writes.length, 1);
    await build.click();
    await preview.getByText(label, { exact: true }).waitFor();
    assert.equal(await preview.getByText(label, { exact: true }).count(), 1);
    await preview.getByText(/Погоджена доплата/).waitFor();
    assert.match(await preview.innerText(), /12[\s\u00a0]510,51/u);
    assert.match(await preview.innerText(), /Первинна назва об’єкта.*Первинна зона A1/su);
    assert.doesNotMatch(await preview.innerText(), /Тестовий об’єкт/);
    await preview.getByAltText('Погоджена накладна · 2026-11-27').waitFor();
    await preview.getByText(/Залишок за фінансовим журналом · 11[\s\u00a0]010,51/u).waitFor();
    const editor = page.locator('#clientPurchasePlanEditor');
    await editor.locator('summary').click();
    await editor.getByLabel('Назва').fill('Ґрунтовка');
    await editor.getByLabel('Кількість').fill('3,5');
    await editor.getByLabel('Одиниця').fill('л');
    await editor.getByRole('checkbox').check();
    await editor.getByRole('button', { name: 'Опублікувати план' }).click();
    await preview.getByText('Ґрунтовка · 3.5 л').waitFor();
    const paymentPanel = page.locator('#clientReportPayments');
    await paymentPanel.locator('summary').click();
    await paymentPanel.getByRole('checkbox').check();
    await paymentPanel.getByRole('button', { name: 'Підтвердити прив’язку' }).click();
    await paymentPanel.locator('li').filter({ hasText: /2026-11-30.*85,00/u }).waitFor();
    await paymentPanel.getByRole('button',{name:'Додати оригінальну валюту підтверджених оплат до звіту'}).click();
    await preview.getByText(/2\.00 USD.*85\.00 UAH.*вже у балансі/u).waitFor();
    await preview.getByText(/Залишок за фінансовим журналом · 11[\s\u00a0]010,51/u).waitFor();
    assert.match(await preview.innerText(), /12[\s\u00a0]510,51/u);

    const photos = page.locator('#clientReportPhotos');
    await photos.getByRole('button', { name: /Готова стіна.*Після/ }).click();
    await photos.getByRole('checkbox', { name: /Готова стіна.*Після/ }).check();
    assert.equal(await photos.getByRole('button', { name: /До початку/ }).count(), 0);
    const printEvent = page.waitForEvent('popup');
    await page.locator('#clientReportPrint').click();
    const print = await printEvent;
    await print.getByText(label, { exact: true }).waitFor();
    assert.equal(await print.locator('.client-print-works tbody tr img').count(), 1);
    await print.getByAltText('Погоджена накладна · 2026-11-27').waitFor();
    assert.match(await print.locator('body').innerText(), /12[\s\u00a0]510,51/u);
    await print.close();

    const csvEvent = page.waitForEvent('download');
    await page.locator('#clientReportCsv').click();
    const csv = await readFile(await (await csvEvent).path(), 'utf8');
    assert.equal(csv.split(label).length, 2);
    assert.match(csv, /Готова стіна A1.*100.*[mм]².*12500\.01/);
    assert.match(csv, /Погоджена доплата.*10\.50/);
    assert.match(csv, /12510\.51/);
    assert.match(csv, /Залишок за фінансовим журналом.*11010\.51/);
    assert.match(csv,/2\.00 USD.*85\.00 UAH.*вже у балансі/u);
    assert.match(csv, /Ґрунтовка.*3\.5/);
    assert.doesNotMatch(csv, /9999|PRIVATE/);

    const dimensionsEvent = page.waitForEvent('download');
    await page.locator('#clientLocationCsv').click();
    const dimensionsCsv = await readFile(await (await dimensionsEvent).path(), 'utf8');
    assert.match(dimensionsCsv, /"Поверх","Первинний поверх","12500\.01"/u);
    assert.match(dimensionsCsv, /"Приміщення","Первинний поверх \/ Первинне приміщення","12500\.01"/u);
    assert.match(dimensionsCsv, /"Вид роботи","Оздоблення","12500\.01"/u);
    assert.doesNotMatch(dimensionsCsv, /12510\.51|Погоджена доплата|PRIVATE|9999/u);
    assert.doesNotMatch(csv, /Первинний поверх/u);

    const xlsxEvent = page.waitForEvent('download');
    await page.locator('#clientReportXlsx').click();
    const workbook = await xlsxEvent;
    const sheet = await sheetXml(workbook);
    const locationSheet = await sheetXml(workbook, 2);
    assert.match(locationSheet, /Первинний поверх \/ Первинне приміщення/u);
    assert.match(locationSheet, /<c r="C3"><v>12500\.01<\/v><\/c>/u);
    assert.doesNotMatch(locationSheet, /12510\.51|Погоджена доплата|PRIVATE|9999/u);
    assert.equal(sheet.split(label).length, 2);
    const exportRows = [...sheet.matchAll(/<row r="(\d+)">([\s\S]*?)<\/row>/g)]
      .map(([, line, xml]) => ({line:Number(line),xml}));
    function rowWith(text) {
      const matches=exportRows.filter(row=>row.xml.includes(text));
      assert.equal(matches.length,1,'one workbook row for '+text);
      return matches[0];
    }
    const operation=rowWith(label), payable=rowWith('Разом до оплати');
    const frozenBalance=rowWith('Залишок за фінансовим журналом'), planRow=rowWith('Ґрунтовка');
    const chargeRow=rowWith('Погоджена доплата');
    assert.ok(frozenBalance.line < operation.line && operation.line < chargeRow.line &&
      chargeRow.line < payable.line && payable.line < planRow.line);
    assert.equal(exportRows.find(row => /<c r="I\d+"><v>/.test(row.xml)).line,operation.line);
    assert.ok(operation.xml.includes('<c r="G'+operation.line+'"><v>100</v></c>'));
    assert.ok(operation.xml.includes('<c r="I'+operation.line+'"><v>12500.01</v></c>'));
    assert.ok(chargeRow.xml.includes('<c r="I'+chargeRow.line+'"><v>10.5</v></c>'));
    assert.ok(payable.xml.includes('<c r="J'+payable.line+'"><f>ROUND(SUM(I'+operation.line+':I'+
      (payable.line-1)+'),2)</f><v>12510.51</v></c>'));
    assert.ok(frozenBalance.xml.includes('<c r="J'+frozenBalance.line+'"><v>11010.51</v></c>'));
    assert.ok(!/<c r="I\d+"><v>/.test(planRow.xml));
    assert.doesNotMatch(sheet, /9999|PRIVATE/);

    await page.locator('#clientWeek').fill('2026-11-30');
    assert.equal(await page.locator('#clientLocationCsv').isVisible(), false);
    await build.click();
    await preview.getByText('За цей тиждень затверджених робіт немає.').waitFor();
    assert.ok(await page.locator('#clientReportCsv').isDisabled());
    assert.deepEqual(queries, [
      ['2026-11-23', '2026-11-29'], ['2026-11-23', '2026-11-29'], ['2026-11-23', '2026-11-29'], ['2026-11-30', '2026-12-06'],
    ]);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('uses exact custom publication periods and prevents reports crossing the cutover', async () => {
  const browser = await launchBrowser();
  const cutover = '2026-11-23';
  const legacyLabel = 'Робота до переходу';
  const publishedLabel = 'Підтверджена операція після переходу';
  const nextLabel = 'Операція наступного періоду';
  const legacy = [];
  const published = [];
  const photos = [];
  const flow = await openPage(browser, request => {
    const { pathname, searchParams } = request;
    if (pathname.endsWith('/sbuild_client_operation_cutover')) return { json: cutover };
    if (pathname.endsWith('/sbuild_owner_work_report_rates') && searchParams.has('p_start')) {
      legacy.push([searchParams.get('p_start'), searchParams.get('p_end')]);
      return { json: [{ ...approved, work_date: '2026-11-22', description: legacyLabel }] };
    }
    const publicationBounds = () => {
      assert.equal(searchParams.get('project'), projectId);
      return [searchParams.get('start_day'), searchParams.get('end_day')];
    };
    if (pathname.endsWith('/sbuild_client_operation_headings')) return { json: [
      { operation_id: approvedId, project_name: 'Первинна назва об’єкта', zone_label: 'Первинна зона A1' },
    ] };
    if (pathname.endsWith('/sbuild_client_operation_lines')) {
      const bounds = publicationBounds();
      published.push(bounds);
      const description = bounds[0] === cutover && bounds[1] === '2026-12-10' ? publishedLabel
        : bounds[0] === '2026-12-11' && bounds[1] === '2026-12-15' ? nextLabel : '';
      return { json: description ? [{ operation_id: approvedId, zone_id: 'zone', description,
        quantity: 2, unit: 'м²', subtotal: 25000 }] : [] };
    }
    if (pathname.endsWith('/sbuild_client_operation_photos')) {
      photos.push(publicationBounds());
      return { json: [] };
    }
    return mock(request);
  });

  try {
    const { page } = flow;
    await signIn(page);
    await page.locator('[data-tab="reports"]').click();
    await page.locator('#sbuildPhotos > summary').click();
    await page.locator('#photoProject option').filter({ hasText: 'Тестовий об’єкт' }).waitFor({ state: 'attached' });
    const start = page.locator('#clientWeek');
    const end = page.locator('#clientEnd');
    const build = page.locator('#clientReportBuild');
    const preview = page.locator('#clientReportResult');
    const status = page.locator('#clientReportStatus');

    await start.fill('2026-11-16');
    await end.fill('');
    await build.click();
    await preview.getByText(legacyLabel, { exact: true }).waitFor();
    assert.match(await preview.innerText(), /2026-11-16 — 2026-11-22/u);
    assert.deepEqual(legacy, [['2026-11-16', '2026-11-22']]);
    assert.deepEqual(published, []);

    await end.fill(cutover);
    await build.click();
    await status.filter({ hasText: 'Оберіть період в одному режимі публікації.' }).waitFor();
    assert.equal(await preview.locator('article').count(), 0);
    assert.ok(await page.locator('#clientReportCsv').isDisabled());
    assert.deepEqual(legacy, [['2026-11-16', '2026-11-22']]);
    assert.deepEqual(published, []);

    await start.fill(cutover);
    await end.fill('2026-12-10');
    await build.click();
    await preview.getByText(publishedLabel, { exact: true }).waitFor();
    await page.waitForFunction(() => !document.querySelector('#clientReportBuild').disabled);
    assert.match(await preview.innerText(), /2026-11-23 — 2026-12-10/u);
    assert.deepEqual(legacy, [['2026-11-16', '2026-11-22']]);
    assert.deepEqual(published, [[cutover, '2026-12-10']]);
    assert.deepEqual(photos, published);

    await end.fill('2026-12-09');
    await build.click();
    await preview.getByText('За цей період опублікованих робіт немає.', { exact: true }).waitFor();
    assert.equal(await preview.getByText(publishedLabel, { exact: true }).count(), 0);
    assert.ok(await page.locator('#clientReportCsv').isDisabled());

    await start.fill('2026-12-11');
    await end.fill('2026-12-15');
    await build.click();
    await preview.getByText(nextLabel, { exact: true }).waitFor();
    await page.waitForFunction(() => !document.querySelector('#clientReportBuild').disabled);
    assert.deepEqual(published, [[cutover, '2026-12-10'], [cutover, '2026-12-09'], ['2026-12-11', '2026-12-15']]);
    assert.deepEqual(photos, [published[0], published[2]]);

    await end.fill('2026-12-10');
    const cutoverReads = () => flow.seen.filter(({ pathname }) =>
      pathname.endsWith('/sbuild_client_operation_cutover')).length;
    const readsBeforeInvalidPeriod = cutoverReads();
    await build.press('Enter');
    await status.filter({ hasText: 'Вкажіть коректні межі періоду звіту.' }).waitFor();
    assert.equal(await end.evaluate(input => input === document.activeElement), true);
    assert.equal(await start.inputValue(), '2026-12-11');
    assert.equal(await end.inputValue(), '2026-12-10');
    assert.equal(cutoverReads(), readsBeforeInvalidPeriod);
    assert.equal(await preview.locator('article').count(), 0);
    assert.equal(published.length, 3);
    assert.equal(photos.length, 2);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('blocks published report exports when charges or receipts are unavailable and retries empty results', async () => {
  const browser = await launchBrowser();
  const start = '2026-11-23';
  const end = '2026-12-10';
  const workLabel = 'Опубліковане оздоблення';
  const chargeLabel = 'Попередня опублікована доплата';
  let extras = 'present';
  const flow = await openPage(browser, request => {
    const { pathname, searchParams } = request;
    if (pathname.endsWith('/sbuild_client_operation_cutover')) return { json: start };
    if (pathname.endsWith('/sbuild_client_operation_headings')) return { json: [
      { operation_id: approvedId, project_name: 'Первинна назва об’єкта', zone_label: 'Первинна зона A1' },
    ] };
    if (pathname.endsWith('/sbuild_client_operation_lines')) return { json: [{
      operation_id: approvedId, zone_id: 'zone', description: workLabel,
      quantity: 2, unit: 'м²', subtotal: 25000
    }] };
    if (/\/sbuild_client_operation_charge(?:_details|s)$/.test(pathname)) {
      assert.equal(searchParams.get('project'), projectId);
      assert.equal(searchParams.get('start_day'), start);
      assert.equal(searchParams.get('end_day'), end);
      if (extras === 'missing-charges') return { status: 404, json: {
        code: 'PGRST202', message: 'Could not find function'
      } };
      return { json: extras === 'present' ? [{
        charge_date: start, kind: 'material', description: chargeLabel, subtotal: 4237
      }] : [] };
    }
    if (pathname.endsWith('/sbuild_client_operation_receipts')) {
      assert.equal(searchParams.get('project'), projectId);
      assert.equal(searchParams.get('start_day'), start);
      assert.equal(searchParams.get('end_day'), end);
      if (extras === 'failed-receipts') return { status: 400, json: {
        code: '22023', message: 'Receipt data could not be read'
      } };
      return { json: extras === 'present' ? [{
        operation_id: approvedId, receipt_date: start, image_base64: image.toString('base64')
      }] : [] };
    }
    if (pathname.endsWith('/sbuild_client_operation_photos')) return { json: [] };
    return mock(request);
  });
  try {
    const { page, seen } = flow;
    await signIn(page);
    await page.locator('[data-tab="reports"]').click();
    await page.locator('#sbuildPhotos > summary').click();
    await page.locator('#photoProject option').filter({ hasText: 'Тестовий об’єкт' }).waitFor({ state: 'attached' });
    await page.locator('#clientWeek').fill(start);
    await page.locator('#clientEnd').fill(end);
    const build = page.locator('#clientReportBuild');
    const preview = page.locator('#clientReportResult');
    const status = page.locator('#clientReportStatus');
    const receipt = preview.getByAltText('Погоджений чек · ' + start);
    const exports = ['#clientReportCsv', '#clientReportXlsx', '#clientReportPrint'];
    const failed = 'Не вдалося завантажити доплати або чеки. Повторіть формування звіту.';

    for (const failure of ['missing-charges', 'failed-receipts']) {
      extras = 'present';
      await build.click();
      await preview.getByText(workLabel, { exact: true }).waitFor();
      await preview.getByText(chargeLabel, { exact: false }).waitFor();
      const text = await preview.innerText();
      assert.ok(text.indexOf(chargeLabel) < text.indexOf(workLabel));
      await receipt.waitFor();
      for (const selector of exports) assert.ok(await page.locator(selector).isEnabled());

      extras = failure;
      await build.click();
      await status.filter({ hasText: failed }).waitFor();
      assert.equal(await preview.locator('article').count(), 0);
      assert.equal(await receipt.count(), 0);
      assert.doesNotMatch(await preview.innerText(), new RegExp(workLabel + '|' + chargeLabel, 'u'));
      for (const selector of exports) assert.ok(await page.locator(selector).isDisabled());

      extras = 'empty';
      await build.click();
      await preview.getByText(workLabel, { exact: true }).waitFor();
      assert.doesNotMatch(await preview.innerText(), new RegExp(chargeLabel, 'u'));
      assert.equal(await receipt.count(), 0);
      assert.doesNotMatch(await status.innerText(), /Не вдалося/u);
      for (const selector of exports) assert.ok(await page.locator(selector).isEnabled());
    }

    const download = page.waitForEvent('download');
    await page.locator('#clientReportCsv').click();
    const csv = await readFile(await (await download).path(), 'utf8');
    assert.match(csv, new RegExp(workLabel, 'u'));
    assert.doesNotMatch(csv, new RegExp(chargeLabel, 'u'));
    assert.ok(!seen.some(({ pathname }) => pathname.endsWith('/sbuild_client_report_charges')));
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('client preview and exports keep neighbouring subsegments separately detailed', async () => {
  const browser = await launchBrowser();
  const adjacent = { ...approved, id: '00000000-0000-4000-8000-000000000012',
    zone_id: 'adjacent', description: 'Другий отвір', quantity: 3, client_rate: 80 };
  const flow = await openPage(browser, request => {
    const { method, pathname, searchParams } = request;
    if (method === 'GET' && pathname.endsWith('/rpc/sbuild_owner_work_report_rates') && searchParams.has('p_start')) {
      return { json: [{ ...approved, description: 'Перший отвір' }, adjacent] };
    }
    if (method === 'GET' && pathname.endsWith('/sbuild_zones')) return { json: [
      { id: 'floor', name: 'Поверх 1', parent_id: null },
      { id: 'room', name: 'Кімната 2', parent_id: 'floor' },
      { id: 'segment', name: 'A', parent_id: 'room' },
      { id: 'zone', name: 'A1', parent_id: 'segment' },
      { id: 'adjacent', name: 'A2', parent_id: 'segment' },
    ] };
    if (method === 'GET' && pathname.endsWith('/sbuild_work_photos')) return { json: [] };
    return mock(request);
  });
  try {
    const { page } = flow;
    await signIn(page);
    await page.locator('[data-tab="reports"]').click();
    await page.locator('#sbuildPhotos > summary').click();
    await page.locator('#photoProject option').filter({ hasText: 'Тестовий об’єкт' }).waitFor({ state: 'attached' });
    await page.locator('#clientWeek').fill('2026-11-23');
    await page.locator('#clientReportBuild').click();
    const result = page.locator('#clientReportResult');
    await result.getByText('Поверх 1 / Кімната 2 / A / A1', { exact: true }).waitFor();
    await result.getByText('Поверх 1 / Кімната 2 / A / A2', { exact: true }).waitFor();
    assert.doesNotMatch(await result.innerText(), /9999/);
    const csvDownload = page.waitForEvent('download');
    await page.locator('#clientReportCsv').click();
    const csv = await readFile(await (await csvDownload).path(), 'utf8');
    assert.match(csv, /Поверх 1 \/ Кімната 2 \/ A \/ A1.*Перший отвір.*250\.00/u);
    assert.match(csv, /Поверх 1 \/ Кімната 2 \/ A \/ A2.*Другий отвір.*240\.00/u);
    const xlsxDownload = page.waitForEvent('download');
    await page.locator('#clientReportXlsx').click();
    const sheet = await sheetXml(await xlsxDownload);
    assert.match(sheet, /Поверх 1 \/ Кімната 2 \/ A \/ A1.*Перший отвір/su);
    assert.match(sheet, /Поверх 1 \/ Кімната 2 \/ A \/ A2.*Другий отвір/su);
    assert.match(sheet, /<v>490<\/v>/);
    flow.assertClean();
  } finally {
    await browser.close();
  }
});

test('customer opens only shared weekly reports and refresh clears a revoked share', async () => {
  const browser = await launchBrowser();
  let allowed = true;
  const another = '00000000-0000-4000-8000-000000000098';
  let submitted;
  let reportProjectsAvailable = true;
  const flow = await openPage(browser, request => {
    const { pathname, searchParams, body } = request;
    if (pathname.endsWith('/sbuild_request_customer_volume_recheck')) {
      assert.deepEqual(body, { p_project_id: projectId, p_week_start: '2026-11-23', p_group_number: 1, p_line_number: 1 });
      return { json: true };
    }
    if (pathname.endsWith('/sbuild_customer_hidden_work_projects')) {
      return { json: allowed ? [{ project_id: projectId, name: 'Дозволений об’єкт' }] : [] };
    }
    if (pathname.endsWith('/sbuild_customer_hidden_work_archive')) {
      return { json: allowed && searchParams.get('p_project_id') === projectId
        ? [{ image_base64: image.toString('base64'), granted_at: '2026-11-29T12:00:00Z' }] : [] };
    }
    if (pathname.endsWith('/sbuild_customer_request_projects')) {
      return { json: allowed ? [{ project_id: another, name: 'Об’єкт без звіту' }] : [] };
    }
    if (pathname.endsWith('/sbuild_customer_request_inbox')) {
      assert.equal(searchParams.get('project_id'), 'eq.' + another);
      return { json: submitted ? [submitted] : [] };
    }
    if (pathname.endsWith('/sbuild_submit_customer_request')) {
      assert.equal(body.p_project_id, another);
      assert.equal(body.p_subject, 'Уточнення доступу');
      submitted = { id: body.p_id, subject: body.p_subject, body: body.p_body,
        submitted_at: '2026-12-03T12:00:00Z', status: 'received' };
      return { json: submitted.id };
    }
    if (pathname.endsWith('/sbuild_customer_visible_projects')) {
      if (!reportProjectsAvailable) return { status: 503, json: { message: 'Report list fixture unavailable' } };
      return { json: allowed ? [{ project_id: projectId, name: 'Дозволений об’єкт' }] : [] };
    }
    if (pathname.endsWith('/sbuild_customer_report_snapshots')) {
      if (searchParams.get('p_project_id') === another) return { json: [] };
      assert.equal(searchParams.get('p_project_id'), projectId);
      return { json: allowed ? [{ week_start: '2026-11-23', report: {
        project: 'Дозволений об’єкт',
        period: { start: '2026-11-23', end: '2026-11-29' },
        groups: [['Кімната', [{ date: '2026-11-27', description: 'Дозволена робота', quantity: '2', unit: 'м²', subtotal: 25000 }]]]
      } }] : [] };
    }
    return mock(request, 'client');
  });
  try {
    const { page } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill(user.email);
    await page.locator('#password').fill('synthetic-secret');
    await page.locator('#login button').first().click();
    const cabinet = page.locator('#sbuildCustomerCabinet');
    await cabinet.getByText('2026-11-23 — 2026-11-29', { exact: true }).filter({ visible: true }).click();
    await cabinet.getByText('Дозволена робота', { exact: true }).waitFor();
    await cabinet.getByRole('heading', { name: 'Хід робіт за доступними звітами' }).waitFor();
    await cabinet.getByText('2026-11-23 — 2026-11-29 · 2 м²', { exact: true }).waitFor();
    await cabinet.getByText('Запитати перевірку обсягу', { exact: true }).click();
    await cabinet.getByRole('button', { name: 'Подати запит' }).click();
    await cabinet.getByText('Запит подано.', { exact: true }).waitFor();
    await cabinet.getByText('Архів прихованих робіт', { exact: true }).click();
    const sharedCopy = cabinet.getByRole('img', { name: 'Прихована робота · 2026-11-29' });
    await sharedCopy.waitFor();
    assert.match(await sharedCopy.getAttribute('src'), /^blob:/);
    const sharedSrc = await sharedCopy.getAttribute('src');
    const archiveLanguage = page.locator('[data-app-language]');
    const archiveReads = () => flow.seen.filter(request => request.pathname.endsWith('/sbuild_customer_hidden_work_archive')).length;
    const readsBeforeLanguageSwitch = archiveReads();
    await archiveLanguage.selectOption('en');
    assert.equal(await cabinet.getByRole('img', { name: 'Concealed work · 2026-11-29' }).getAttribute('src'), sharedSrc);
    await archiveLanguage.selectOption('ru');
    assert.equal(await cabinet.getByRole('img', { name: 'Скрытая работа · 2026-11-29' }).getAttribute('src'), sharedSrc);
    await archiveLanguage.selectOption('uk');
    assert.equal(await sharedCopy.getAttribute('src'), sharedSrc);
    assert.equal(archiveReads(), readsBeforeLanguageSwitch);
    assert.equal(await page.locator('#workspace').isVisible(), false);
    assert.equal(await cabinet.getByRole('combobox', { name: 'Об’єкт' }).locator('option').count(), 2);
    await cabinet.getByRole('combobox', { name: 'Об’єкт' }).selectOption(another);
    await cabinet.getByText('Для цього об’єкта немає доступних звітів.').waitFor();
    await cabinet.getByText('Мої заявки', { exact: true }).click();
    const requests = cabinet.locator('[data-customer-requests]');
    await requests.getByLabel('Тема').fill('Збережена назва');
    const language = page.locator('[data-app-language]');
    await language.selectOption('en');
    await cabinet.getByRole('heading', { name: 'Customer workspace' }).waitFor();
    assert.equal(await requests.getByLabel('Subject').inputValue(), 'Збережена назва');
    await language.selectOption('ru');
    await cabinet.getByRole('button', { name: 'Обновить отчёты' }).waitFor();
    await language.selectOption('uk');
    await requests.getByLabel('Тема').fill('Уточнення доступу');
    await requests.getByLabel('Опис').fill('Потрібна деталь щодо приймання.');
    await requests.getByRole('button', { name: 'Подати заявку' }).click();
    await requests.getByText('Уточнення доступу', { exact: true }).waitFor();
    reportProjectsAvailable = false;
    await cabinet.getByRole('button', { name: 'Оновити звіти' }).click();
    await cabinet.getByText('Для цього об’єкта немає доступних звітів.').waitFor();
    await cabinet.getByText('Мої заявки', { exact: true }).click();
    await requests.getByText('Уточнення доступу', { exact: true }).waitFor();
    reportProjectsAvailable = true;
    allowed = false;
    await cabinet.getByRole('button', { name: 'Оновити звіти' }).click();
    await cabinet.getByText('Немає доступних об’єктів.').waitFor();
    assert.equal(await requests.getByText('Уточнення доступу', { exact: true }).count(), 0);
    assert.equal(await cabinet.getByText('Дозволена робота', { exact: true }).count(), 0);
    assert.equal(await cabinet.getByRole('heading', { name: 'Хід робіт за доступними звітами' }).count(), 0);
    assert.equal(await sharedCopy.count(), 0);
    assert.ok(!flow.seen.some(request => request.pathname.startsWith('/storage/')));
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('charges an exact consumption source and keeps realized material margin out of the client view', async () => {
  const browser = await launchBrowser();
  const actor = '00000000-0000-4000-8000-000000000091';
  const operation = '00000000-0000-4000-8000-000000000092';
  const writes = [];
  let charge;
  let issued = false;
  const flow = await openPage(browser, request => {
    const { method, pathname, body, searchParams } = request;
    if (pathname.endsWith('/sbuild_consumption_charge_candidates')) {
      assert.equal(searchParams.get('p_project_id'), projectId);
      assert.equal(searchParams.get('p_from'), '2026-11-23');
      assert.equal(searchParams.get('p_to'), '2026-11-29');
      return { json: charge ? [] : [{
        actor_id: actor, operation_id: operation, charge_date: '2026-11-27',
        material: 'Матеріал із джерелом', zone_label: 'Зона А', quantity: 2, unit: 'кг',
      }] };
    }
    if (pathname.endsWith('/sbuild_confirm_consumption_client_charge')) {
      writes.push(body);
      assert.equal(body.p_project_id, projectId);
      assert.equal(body.p_actor_id, actor);
      assert.equal(body.p_operation_id, operation);
      assert.equal(body.p_client_unit_price_cents, 5900);
      assert.equal(body.p_confirm, true);
      charge = { id: body.p_charge_id, project_id: projectId, kind: 'material', charge_date: '2026-11-27',
        description: 'Матеріал із джерелом', amount_cents: 11800, quantity: 2, unit: 'кг', unit_price_cents: 5900 };
      return { json: charge.id };
    }
    if (pathname.endsWith('/sbuild_client_operation_cutover')) return { json: '2026-11-23' };
    if (pathname.endsWith('/sbuild_client_operation_lines')) return { json: issued ? [{
      operation_id: approvedId, zone_id: 'zone', description: 'Опублікована робота', quantity: 1,
      unit: 'м²', subtotal: 5000,
    }] : [] };
    if (pathname.endsWith('/sbuild_client_operation_headings')) return { json: [
      { operation_id: approvedId, project_name: 'Тестовий об’єкт', zone_label: 'Зона А' },
    ] };
    if (pathname.endsWith('/sbuild_client_operation_charge_details')) return { json: issued ? [{
      operation_id: approvedId, charge_date: charge.charge_date, kind: charge.kind, description: charge.description,
      subtotal: String(charge.amount_cents), quantity: String(charge.quantity), unit: charge.unit,
      unit_price_cents: String(charge.unit_price_cents),
    }] : [] };
    if (pathname.endsWith('/sbuild_published_consumption_margin')) {
      assert.equal(searchParams.get('p_project_id'), projectId);
      assert.equal(searchParams.get('p_start'), '2026-11-23');
      assert.equal(searchParams.get('p_end'), '2026-11-29');
      return { json: [{ charge_id: charge.id, charged_cents: '11800', cost_cents: '8000', margin_cents: '3800' }] };
    }
    if (method === 'GET' && pathname.endsWith('/sbuild_client_report_charges')) return { json: charge ? [charge] : [] };
    if (pathname.endsWith('/sbuild_owner_work_report_rates') && searchParams.has('p_start')) return { json: [] };
    return mock(request);
  });
  try {
    const { page } = flow;
    await signIn(page);
    await page.locator('[data-tab="reports"]').click();
    await page.locator('#sbuildPhotos > summary').click();
    await page.locator('#photoProject option').filter({ hasText: 'Тестовий об’єкт' }).waitFor({ state: 'attached' });
    await page.locator('#clientWeek').fill('2026-11-23');
    await page.locator('#clientReportCharges > summary').click();
    const panel = page.locator('#consumptionClientCharge');
    await panel.locator('summary').click();
    await panel.getByRole('button', { name: 'Завантажити використані матеріали' }).click();
    const source = panel.getByLabel('Запис фактичного використання');
    await source.locator('option').filter({ hasText: 'Зона А · Матеріал із джерелом · 2 кг' }).waitFor({ state: 'attached' });
    await source.selectOption('0');
    await panel.getByLabel('Ціна замовника за одиницю, грн').fill('59,00');
    const approve = panel.getByRole('button', { name: 'Погодити використаний матеріал' });
    await approve.click();
    assert.equal(writes.length, 0);
    await panel.getByRole('checkbox').check();
    await approve.click();
    const report = page.locator('#clientReportResult');
    await panel.getByText('Позицію з джерелом використання погоджено.', { exact: true }).waitFor();
    await page.locator('#clientReportBuild').waitFor();
    assert.equal(await report.getByText(/Матеріал із джерелом/).count(), 0);
    issued = true;
    await page.locator('#clientReportBuild').click();
    await report.getByText(/Матеріал із джерелом/).waitFor();
    await panel.getByRole('button', { name: 'Звірити маржу виданих матеріалів' }).click();
    await panel.getByText(/Видано 118,00.*Собівартість 80,00.*Маржа 38,00/).waitFor();
    assert.doesNotMatch(await report.innerText(), /Собівартість|Маржа|80,00|38,00/);
    assert.equal(writes.length, 1);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('a report notice is queued only by explicit action for an allowed customer', async () => {
  const browser = await launchBrowser();
  const customer = '00000000-0000-4000-8000-000000000999';
  const notices = [];
  let allowed = false;
  const flow = await openPage(browser, request => {
    const { pathname, body, searchParams } = request;
    if (pathname.endsWith('/sbuild_customer_snapshot_candidates')) {
      assert.equal(searchParams.get('p_project_id'), projectId);
      assert.equal(searchParams.get('p_week_start'), '2026-11-23');
      return { json: [{ customer_id: customer, name: 'Замовник QA', allowed }] };
    }
    if (pathname.endsWith('/sbuild_set_customer_snapshot_access')) {
      assert.equal(body.p_customer_id, customer);
      allowed = body.p_allowed;
      return { status: 204 };
    }
    if (pathname.endsWith('/sbuild_queue_customer_report_notification')) {
      assert.equal(allowed, true);
      notices.push(body);
      return { json: '00000000-0000-4000-8000-000000000998' };
    }
    return mock(request);
  });
  try {
    const { page } = flow;
    await signIn(page);
    await page.locator('[data-tab="reports"]').click();
    await page.locator('#sbuildPhotos > summary').click();
    await page.locator('#photoProject option').filter({ hasText: 'Тестовий об’єкт' }).waitFor({ state: 'attached' });
    await page.locator('#clientWeek').fill('2026-11-23');
    const share = page.locator('#customerSnapshotShare');
    await share.locator(':scope > summary').click();
    const customerRow = share.locator('li').filter({ hasText: 'Замовник QA' });
    const notify = customerRow.getByRole('button', { name: 'Повідомити про звіт у Telegram', exact: true });
    await customerRow.getByRole('button', { name: 'Надати доступ', exact: true }).waitFor();
    assert.equal(await notify.count(), 0);
    await customerRow.getByRole('button', { name: 'Надати доступ', exact: true }).click();
    await notify.waitFor();
    assert.equal(notices.length, 0);
    await notify.click();
    await share.getByText('Сповіщення додано до черги.', { exact: true }).waitFor();
    assert.deepEqual(notices, [{ p_project_id: projectId, p_week_start: '2026-11-23',
      p_customer_id: customer, p_confirm: true }]);
    await customerRow.getByRole('button', { name: 'Відкликати доступ', exact: true }).click();
    await notify.waitFor({ state: 'hidden' });
    assert.equal(notices.length, 1);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('customer network warning and report empty state follow language without refetching', async () => {
  const browser = await launchBrowser();
  const flow = await openPage(browser, request => {
    const { pathname } = request;
    if (pathname.endsWith('/sbuild_customer_visible_projects')) return { status: 503, json: { message: 'Unavailable in QA' } };
    if (pathname.endsWith('/sbuild_customer_hidden_work_projects')) return { json: [{ project_id: projectId, name: 'Об’єкт QA' }] };
    if (/\/sbuild_customer_(?:request_projects|report_snapshots|hidden_work_archive)$/.test(pathname)) return { json: [] };
    return mock(request, 'client');
  });
  try {
    const { page } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill(user.email);
    await page.locator('#password').fill('fake-password');
    await page.locator('#login button').first().click();
    const cabinet = page.locator('#sbuildCustomerCabinet');
    const language = page.locator('[data-app-language]');
    await cabinet.getByText('Для цього об’єкта немає доступних звітів.', { exact: true }).waitFor();
    await cabinet.getByText('Не вдалося перевірити частину об’єктів. Спробуйте оновити.', { exact: true }).waitFor();
    const feedCount = () => flow.seen.filter(row => row.pathname.includes('/sbuild_customer_')).length;
    const before = feedCount();
    await language.selectOption('en');
    assert.equal(await cabinet.getByText('No reports are available for this project.', { exact: true }).count(), 1);
    assert.equal(await cabinet.getByText('Some projects could not be checked. Try refreshing.', { exact: true }).count(), 1);
    assert.equal(await cabinet.locator('select option').textContent(), 'Об’єкт QA');
    await language.selectOption('ru');
    assert.equal(await cabinet.getByText('Для этого объекта нет доступных отчётов.', { exact: true }).count(), 1);
    assert.equal(feedCount(), before);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('the weekly report includes every approved charge when PostgREST caps the page',async()=>{
 const browser=await launchBrowser();
 const charges=[125,235,340].map((amount_cents,index)=>({
   id:'10000000-0000-4000-8000-'+String(920+index).padStart(12,'0'),
   charge_date:'2026-11-2'+(3+index),kind:'material',description:'Синтетична доплата '+(index+1),amount_cents,
 }));
 const offsets=[];
 const flow=await openPage(browser,request=>{
   if(request.method==='GET'&&request.pathname.endsWith('/sbuild_client_report_charges')){
     const start=Number(request.searchParams.get('offset')??0),data=charges.slice(start,start+2);
     offsets.push(start);
     return {json:data,headers:{'access-control-expose-headers':'content-range','content-range':start+'-'+(start+data.length-1)+'/'+charges.length}};
   }
   if(request.method==='GET'&&request.pathname.endsWith('/sbuild_owner_work_report_rates')&&request.searchParams.has('p_start')){
     return {json:[]};
   }
   return mock(request);
 });
 try{
   const {page}=flow;
   await signIn(page);
   await page.locator('[data-tab=reports]').click();
   await page.locator('#sbuildPhotos > summary').click();
   await page.locator('#photoProject option').filter({hasText:'Тестовий об’єкт'}).waitFor({state:'attached'});
   await page.locator('#clientWeek').fill('2026-11-23');
   await page.locator('#clientReportBuild').click();
   const report=page.locator('#clientReportResult');
   await report.getByText('Синтетична доплата 3').waitFor({timeout:3000});
   for(const item of charges)assert.equal(await report.getByText(item.description).count(),1);
   assert.match(await report.innerText(),/7,00/);
   assert.deepEqual(offsets,[0,2]);
   flow.assertClean();
 }finally{await flow.context.close();await browser.close();}
});

test('pending client print never silently omits newly included foreign-payment lines',async()=>{
  const browser=await launchBrowser();
  const flow=await openPage(browser,request=>{
    const {pathname,searchParams}=request;
    if(pathname.endsWith('/sbuild_client_operation_cutover'))return {json:'2026-11-23'};
    if(pathname.endsWith('/sbuild_client_operation_lines'))return {json:[
      {operation_id:approvedId,zone_id:'zone',description:'Синтетична робота QA',quantity:3,unit:'м²',subtotal:25000},
    ]};
    if(pathname.endsWith('/sbuild_client_operation_headings'))return {json:[
      {operation_id:approvedId,project_name:'Тестовий об’єкт',zone_label:'Контрольна зона'},
    ]};
    if(pathname.endsWith('/sbuild_client_operation_photos'))return {json:[
      {operation_id:approvedId,report_id:approvedId,stage:'before',storage_path:previewPath},
    ]};
    if(pathname.endsWith('/sbuild_client_report_foreign_payments')){
      assert.equal(searchParams.get('p_project_id'),projectId);
      assert.equal(searchParams.get('p_start'),'2026-11-23');
      assert.equal(searchParams.get('p_end'),'2026-11-29');
      return {json:[{paid_on:'2026-11-27',currency:'EUR',original_minor:'300',booked_uah_cents:'14500'}]};
    }
    return mock(request);
  });
  try {
    const {page}=flow;
    await page.addInitScript(()=>{
      const open=window.open;
      window.printAttempts=[];
      window.open=(...args)=>{
        const preview=open(...args);
        if(!preview)return preview;
        preview.HTMLImageElement.prototype.decode=()=>new Promise(resolve=>{window.finishClientDecode=resolve;});
        preview.print=()=>{window.printAttempts.push(preview.document.body.innerText);};
        return preview;
      };
    });
    await signIn(page);
    await page.locator('[data-tab="reports"]').click();
    await page.locator('#sbuildPhotos > summary').click();
    await page.locator('#photoProject option').filter({hasText:'Тестовий об’єкт'}).waitFor({state:'attached'});
    await page.locator('#clientWeek').fill('2026-11-23');
    await page.locator('#clientReportBuild').click();
    await page.locator('#clientReportPhotos button').filter({hasText:'До початку'}).click();
    await page.getByRole('checkbox',{name:/Додати фото до звіту.*До початку/}).check();
    const openPrint=async()=>{
      await page.evaluate(()=>{delete window.finishClientDecode;});
      const popup=page.waitForEvent('popup');
      await page.locator('#clientReportPrint').click();
      const view=await popup;
      await page.waitForFunction(()=>typeof window.finishClientDecode==='function');
      return view;
    };
    const first=await openPrint();
    await page.locator('#clientReportPayments > summary').click();
    await page.locator('#clientShowForeignPayments').click();
    await page.locator('#clientReportResult').getByText(/3\.00 EUR/).waitFor();
    const printed=page.waitForFunction(()=>window.printAttempts.length>0);
    const closed=first.waitForEvent('close');
    await page.evaluate(()=>window.finishClientDecode());
    await Promise.race([closed,printed]);
    assert.equal(await page.evaluate(()=>window.printAttempts.length),0);
    await page.getByText('Звіт змінився під час підготовки. Запустіть друк ще раз.',{exact:true}).waitFor();
    const second=await openPrint();
    await page.evaluate(()=>window.finishClientDecode());
    await page.waitForFunction(()=>window.printAttempts.length===1);
    assert.match((await page.evaluate(()=>window.printAttempts))[0],/3\.00 EUR/);
    await second.close();
    flow.assertClean();
  } finally {await flow.context.close();await browser.close();}
});

test('pending client print does not send a stale language after image decoding',async()=>{
  const browser=await launchBrowser();
  const flow=await openPage(browser,request=>{
    const {pathname,searchParams}=request;
    if(pathname.endsWith('/sbuild_client_operation_cutover'))return {json:'2026-11-23'};
    if(pathname.endsWith('/sbuild_client_operation_lines'))return {json:[
      {operation_id:approvedId,zone_id:'zone',description:'Синтетична робота QA',quantity:3,unit:'м²',subtotal:25000},
    ]};
    if(pathname.endsWith('/sbuild_client_operation_headings'))return {json:[
      {operation_id:approvedId,project_name:'Тестовий об’єкт',zone_label:'Контрольна зона'},
    ]};
    if(pathname.endsWith('/sbuild_client_operation_photos'))return {json:[
      {operation_id:approvedId,report_id:approvedId,stage:'before',storage_path:previewPath},
    ]};
    return mock(request);
  });
  try {
    const {page}=flow;
    await page.addInitScript(()=>{
      const open=window.open;
      window.printAttempts=[];
      window.open=(...args)=>{
        const preview=open(...args);
        if(!preview)return preview;
        preview.HTMLImageElement.prototype.decode=()=>new Promise(resolve=>{window.finishClientDecode=resolve;});
        preview.print=()=>{window.printAttempts.push(preview.document.body.innerText);};
        return preview;
      };
    });
    await signIn(page);
    await page.locator('[data-tab="reports"]').click();
    await page.locator('#sbuildPhotos > summary').click();
    await page.locator('#photoProject option').filter({hasText:'Тестовий об’єкт'}).waitFor({state:'attached'});
    await page.locator('#clientWeek').fill('2026-11-23');
    await page.locator('#clientReportBuild').click();
    await page.locator('#clientReportPhotos button').filter({hasText:'До початку'}).click();
    await page.getByRole('checkbox',{name:/Додати фото до звіту.*До початку/}).check();
    const openPrint=async()=>{
      await page.evaluate(()=>{delete window.finishClientDecode;});
      const popup=page.waitForEvent('popup');
      await page.locator('#clientReportPrint').click();
      const view=await popup;
      await page.waitForFunction(()=>typeof window.finishClientDecode==='function');
      return view;
    };
    const first=await openPrint();
    await page.locator('select[data-app-language]').selectOption('en');
    const printed=page.waitForFunction(()=>window.printAttempts.length>0);
    const closed=first.waitForEvent('close');
    await page.evaluate(()=>window.finishClientDecode());
    await Promise.race([closed,printed]);
    assert.equal(await page.evaluate(()=>window.printAttempts.length),0);
    await page.locator('#clientReportStatus').filter({hasText:/printing again/i}).waitFor();
    const second=await openPrint();
    await page.evaluate(()=>window.finishClientDecode());
    await page.waitForFunction(()=>window.printAttempts.length===1);
    assert.equal(await second.evaluate(()=>document.documentElement.lang),'en');
    assert.match((await page.evaluate(()=>window.printAttempts))[0],/Weekly customer report/i);
    await second.close();
    flow.assertClean();
  } finally {await flow.context.close();await browser.close();}
});


test('changing customer language reformats published progress without fetching another snapshot', async () => {
  const browser = await launchBrowser();
  let snapshotReads = 0;
  const flow = await openPage(browser, request => {
    const { pathname } = request;
    if (pathname.endsWith('/sbuild_customer_visible_projects')) {
      return { json: [{ project_id: projectId, name: 'Дозволений об’єкт' }] };
    }
    if (/\/sbuild_customer_(?:request_projects|hidden_work_projects|hidden_work_archive)$/.test(pathname)) return { json: [] };
    if (pathname.endsWith('/sbuild_customer_report_snapshots')) {
      snapshotReads++;
      return { json: [{ week_start: '2026-11-23', report: {
        project: 'Дозволений об’єкт', period: { start: '2026-11-23', end: '2026-11-29' },
        groups: [['Кімната', [{ date: '2026-11-27', description: 'Робота', quantity: '1234,5', unit: 'м²', subtotal: 25000 }]]]
      } }] };
    }
    return mock(request, 'client');
  });
  try {
    const { page } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill(user.email);
    await page.locator('#password').fill('synthetic-secret');
    await page.locator('#login button').first().click();
    const cabinet = page.locator('#sbuildCustomerCabinet');
    const progress = cabinet.locator('section').filter({ has: page.getByRole('heading', { name: /Хід робіт|Ход работ|Work progress/ }) }).locator('li');
    const row = '2026-11-23 — 2026-11-29 · ';
    await progress.waitFor();
    assert.match(await progress.innerText(), /^2026-11-23 — 2026-11-29 · 1\s234,5 м²$/u);
    const originalReads = snapshotReads;
    const project = await cabinet.locator('select').first().inputValue();
    const language = page.locator('[data-app-language]');
    await language.selectOption('ru');
    await cabinet.getByRole('heading', { name: 'Ход работ по доступным отчётам' }).waitFor();
    assert.match(await progress.innerText(), /^2026-11-23 — 2026-11-29 · 1\s234,5 м²$/u);
    await language.selectOption('en');
    await cabinet.getByRole('heading', { name: 'Work progress from available reports' }).waitFor();
    assert.equal(await progress.innerText(), row + '1,234.5 м²');
    assert.equal(await cabinet.locator('select').first().inputValue(), project);
    assert.equal(snapshotReads, originalReads);
    flow.assertClean();
  } finally {
    await browser.close();
  }
});

test('pricing gate • mixed preview cannot print or download, explicit client zero restores exports',{timeout:30000},async t=>{
  const browser=await launchBrowser();t.after(()=>browser.close());
  let confirmed=false;
  const {page,assertClean}=await openPage(browser,req=>{
    if(req.pathname.endsWith('/sbuild_client_price_review'))return {json:{reviewedPrices:[{id:approvedId,rate:approved.client_rate,quantity:2},{id:draftId,rate:confirmed?0:null,quantity:2}],pending:[]}};
    if(req.pathname.endsWith('/sbuild_owner_work_report_rates') && req.searchParams.has('p_start'))
      return {json:[approved,{...approved,id:draftId,description:'Без ставки',client_rate:0}]};
    return mock(req);
  });
  await signIn(page);
  await page.locator('[data-tab="reports"]').click();
  await page.locator('#sbuildPhotos > summary').click();
  await page.locator('#photoProject option').filter({hasText:'Тестовий об’єкт'}).waitFor({state:'attached'});
  await page.locator('#clientWeek').fill('2026-11-23');
  const build=page.locator('#clientReportBuild'),result=page.locator('#clientReportResult');
  await build.click();
  await result.getByText(/Чернетка/).first().waitFor({timeout:4000});
  const buttons=['#clientReportPrint','#clientReportCsv','#clientReportXlsx'];
  for(const selector of buttons)assert.equal(await page.locator(selector).isDisabled(),true);
  assert.doesNotMatch(await result.innerText(),/9999|worker_rate/);
  await page.emulateMedia({media:'print'});
  assert.equal(await result.isVisible(),false);
  await page.emulateMedia({media:'screen'});
  confirmed=true;
  await page.waitForFunction(()=>!document.querySelector('#clientReportBuild').disabled);
  await build.click();
  await page.waitForFunction(()=>!document.querySelector('#clientReportCsv').disabled);
  for(const selector of buttons)assert.equal(await page.locator(selector).isEnabled(),true);
  assert.doesNotMatch(await result.innerText(),/9999|Чернетка/);
  assertClean();
});
