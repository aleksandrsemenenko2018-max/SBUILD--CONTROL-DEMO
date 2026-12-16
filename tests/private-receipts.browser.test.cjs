const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

const user = { id: '00000000-0000-4000-8000-000000000101', aud: 'authenticated' };
const project = { id: '00000000-0000-4000-8000-000000000102', name: 'Об’єкт А', status: 'active' };
const receipt = project.id + '/file.pdf';
const pdf = Buffer.from('%PDF-1.7\nBrowser QA fixture\n');
const expense = { description: 'Тестовий чек', amount: 42, incurred_on: '2026-11-28', receipt_path: receipt };
const external = { ...expense, description: 'Чек постачальника', receipt_path: 'https://seller.example/receipt.pdf' };

function backend(role, active, requests) {
  return ({ method, pathname, authorization }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') {
      return { json: { access_token: 'mock-access', refresh_token: 'mock-refresh', expires_in: 3600, user } };
    }
    if (method === 'GET' && pathname === '/auth/v1/user') return { json: user };
    if (method === 'GET' && pathname === '/storage/v1/object/sbuild-receipts/' + receipt) {
      assert.equal(authorization, 'Bearer mock-access');
      requests.push(pathname);
      return { body: pdf, contentType: 'application/pdf' };
    }
    if (method !== 'GET' || !pathname.startsWith('/rest/v1/')) return;
    if (pathname.endsWith('/sbuild_profiles')) return { json: [{ full_name: 'QA Account', role, active }] };
    if (pathname.endsWith('/sbuild_projects')) return { json: [project] };
    if (pathname.endsWith('/rpc/sbuild_owner_expense_summary')) {
      requests.push(pathname);
      return { json: { total_amount: 84, items: [expense, external] } };
    }
    return { json: [] };
  };
}

async function openWarehouse(page) {
  await page.goto(siteOrigin + '/app.html');
  await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
  await page.locator('#email').fill('qa@example.invalid');
  await page.locator('#password').fill('mock-password');
  await page.locator('#login button').first().click();
  await page.waitForFunction(() => Boolean(document.querySelector('#identity').textContent));
  await page.locator('nav button[data-tab="reports"]').first().click();
  await page.locator('#sbuildMaterials > summary').click();
  await page.locator('#matProject option').filter({ hasText: project.name }).waitFor({ state: 'attached' });
}

test('owner prepares a confirmed local receipt copy without generating a link or sending a message', async () => {
  const browser = await launchBrowser();
  const requests = [];
  const flow = await openPage(browser, backend('owner', true, requests));
  try {
    await flow.page.addInitScript(() => {
      const shared = [];
      Object.defineProperties(navigator, {
        canShare: { value: data => Boolean(data.files?.length) },
        share: { value: async data => { shared.push({ name: data.files[0].name, type: data.files[0].type }); } },
      });
      window.qaSharedFiles = shared;
    });
    await openWarehouse(flow.page);
    const expenses = flow.page.locator('#matExpenses');
    await expenses.getByText('Разом: 84.00 грн').waitFor();
    const externalLink = expenses.getByRole('link', { name: 'Зовнішнє посилання на чек' });
    await externalLink.waitFor();
    assert.equal(await externalLink.getAttribute('href'), 'https://seller.example/receipt.pdf');
    const item = expenses.locator('.item').filter({ hasText: expense.description });
    await item.getByText('Чек', { exact: true }).click();
    const prepare = item.getByRole('button', { name: 'Підготувати копію' });
    assert.equal(await prepare.isEnabled(), false);
    assert.equal(requests.filter(path => path.startsWith('/storage/')).length, 0);
    await item.getByLabel('Підтверджую підготовку копії').check();
    await prepare.click();
    await item.getByText('Копію підготовлено.', { exact: true }).waitFor();
    assert.deepEqual(await flow.page.evaluate(() => window.qaSharedFiles), []);

    const downloadReady = flow.page.waitForEvent('download');
    await item.getByRole('button', { name: 'Завантажити копію' }).click();
    const download = await downloadReady;
    assert.equal(download.suggestedFilename(), 'receipt.pdf');
    assert.deepEqual(await readFile(await download.path()), pdf);

    await item.getByRole('button', { name: 'Поділитися копією' }).click();
    assert.deepEqual(await flow.page.evaluate(() => window.qaSharedFiles), [
      { name: 'receipt.pdf', type: 'application/pdf' },
    ]);
    assert.equal(requests.filter(path => path.startsWith('/storage/')).length, 1);
    assert.equal(flow.seen.some(entry => entry.pathname.includes('/object/sign/')), false);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('worker and inactive owner see neither receipt actions nor a private expense request', async () => {
  const browser = await launchBrowser();
  try {
    for (const [role, active] of [['worker', true], ['owner', false]]) {
      const requests = [];
      const flow = await openPage(browser, backend(role, active, requests));
      try {
        await openWarehouse(flow.page);
        assert.equal(await flow.page.locator('#matExpenses').isVisible(), false);
        assert.deepEqual(requests, []);
        flow.assertClean();
      } finally {
        await flow.context.close();
      }
    }
  } finally {
    await browser.close();
  }
});

test('owner uploads a delivery note to private storage and records its type with the expense', async () => {
  const browser = await launchBrowser();
  const fallback = backend('owner', true, []);
  const uploads = [];
  const writes = [];
  const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC', 'base64');
  const flow = await openPage(browser, request => {
    const { method, pathname, body } = request;
    if (method === 'POST' && pathname.startsWith('/storage/v1/object/sbuild-receipts/')) {
      const path = pathname.slice('/storage/v1/object/sbuild-receipts/'.length);
      uploads.push(path);
      return { json: { Key: 'sbuild-receipts/' + path } };
    }
    if (method === 'POST' && pathname.endsWith('/sbuild_expenses')) {
      writes.push(body);
      return { status: 201, json: null };
    }
    return fallback(request);
  });
  try {
    const { page } = flow;
    await openWarehouse(page);
    const form = page.locator('#matExpenseForm');
    await form.getByLabel('Тип документа').selectOption('delivery_note');
    await form.locator('[name="description"]').fill('Синтетична накладна');
    await form.locator('[name="amount"]').fill('94.50');
    await form.getByRole('button', { name: 'Зберегти витрату' }).click();
    await page.getByText('Додайте файл рахунка або накладної.').waitFor();
    assert.equal(writes.length, 0);
    await form.locator('input[type=file]').setInputFiles({ name: 'note.png', mimeType: 'image/png', buffer: image });
    await form.getByRole('button', { name: 'Зберегти витрату' }).click();
    await page.getByText('Витрату збережено', { exact: true }).waitFor();
    assert.equal(uploads.length, 1);
    assert.ok(uploads[0].startsWith(project.id + '/') && uploads[0].endsWith('.png'));
    assert.equal(writes.length, 1);
    assert.deepEqual({ ...writes[0], incurred_on: undefined }, {
      project_id: project.id, description: 'Синтетична накладна', amount: 94.5,
      receipt_path: uploads[0], entered_by: user.id, document_type: 'delivery_note', incurred_on: undefined
    });
    flow.assertClean();
  } finally {
    await browser.close();
  }
});

test('owner can read the authorized receipt list when the independent warehouse ledger fails', async () => {
  const browser = await launchBrowser();
  const receiptRequests = [];
  const fallback = backend('owner', true, receiptRequests);
  const flow = await openPage(browser, request => {
    if (request.method === 'GET' && request.pathname.endsWith('/sbuild_inventory_movements')) {
      return { status: 400, json: { code: 'P0001', message: 'Складський журнал недоступний (QA)' } };
    }
    return fallback(request);
  });
  try {
    await openWarehouse(flow.page);
    await flow.page.getByText('Складський журнал недоступний (QA)', { exact: true }).waitFor();
    const expenses = flow.page.locator('#matExpenses');
    await expenses.getByText('Разом: 84.00 грн', { exact: true }).waitFor({ timeout: 1500 });
    assert.ok(await expenses.locator('.item').filter({ hasText: expense.description }).getByText('Чек', { exact: true }).isVisible());
    assert.equal(await flow.page.locator('#matMoveForm button').isDisabled(), true);
    assert.equal(await flow.page.locator('#matExpenseForm').isVisible(), false);
    assert.ok(receiptRequests.includes('/rest/v1/rpc/sbuild_owner_expense_summary'));
    assert.equal(receiptRequests.some(path => path.startsWith('/storage/')), false);
    assert.deepEqual(flow.seen.filter(({ method, pathname }) => method !== 'GET' &&
      (pathname.startsWith('/rest/') || pathname.startsWith('/storage/'))), []);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});
