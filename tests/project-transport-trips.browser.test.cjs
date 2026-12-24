const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('owner records a trip once through an interrupted response and reverses it from the other project', async () => {
  const browser = await launchBrowser();
  const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated' };
  const origin = { id: '00000000-0000-4000-8000-000000000011', name: 'Початковий об’єкт', status: 'active' };
  const destination = { id: '00000000-0000-4000-8000-000000000012', name: 'Кінцевий об’єкт', status: 'active' };
  const calls = [];
  const reversals = [];
  const records = new Map();
  const queries = [];
  const flow = await openPage(browser, ({ method, pathname, searchParams, body }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') {
      return { json: { access_token: 'mock-access', refresh_token: 'mock-refresh', expires_in: 3600, user } };
    }
    if (method === 'GET' && pathname === '/auth/v1/user') return { json: user };
    if (method === 'POST' && pathname.endsWith('/sbuild_record_inter_project_transport')) {
      calls.push(body);
      if (!records.has(body.p_id)) records.set(body.p_id, {
        ledger_entry_id: body.p_id, from_project_id: body.p_from_project_id, to_project_id: body.p_to_project_id,
        charge_project_id: body.p_charge_project_id, amount_cents: body.p_amount_cents,
        occurred_on: body.p_occurred_on, description: body.p_description, reversed: false,
      });
      return calls.length === 1 ? { abort: 'failed' } : { json: body.p_id };
    }
    if (method === 'POST' && pathname.endsWith('/sbuild_record_project_finance_entry')) {
      reversals.push(body);
      records.get(body.p_reverses_entry_id).reversed = true;
      return { json: body.p_id };
    }
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
      if (pathname.endsWith('/sbuild_profiles')) return { json: [{ full_name: 'QA Owner', role: 'owner', active: true }] };
      if (pathname.endsWith('/sbuild_projects')) return { json: [origin, destination] };
      if (pathname.endsWith('/sbuild_project_transport_history')) {
        queries.push(searchParams.get('or'));
        return { json: [...records.values()] };
      }
      return { json: [] };
    }
  });
  try {
    const { page } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill('transport@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('#identity').filter({ hasText: 'QA Owner' }).waitFor({ state: 'attached' });
    await page.locator('[data-open="finance"]').click();
    const ledger = page.locator('#projectLedger');
    if (!await ledger.evaluate(element => element.open)) await ledger.locator(':scope > summary').click();
    const panel = page.locator('#projectTransportTrips');
    await panel.locator(':scope > summary').click();
    const form = panel.locator('#projectTransportTripsForm');
    await form.locator('[name=destination]').selectOption(destination.id);
    assert.equal(await form.locator('[name=charged]').inputValue(), '');
    await form.locator('[name=charged]').selectOption(origin.id);
    await form.locator('[name=occurredOn]').fill('2026-01-05');
    await form.locator('[name=amount]').fill('385,50');
    await form.locator('[name=description]').fill('Переїзд із матеріалами');
    const submit = form.getByRole('button', { name: 'Записати переїзд' });
    await submit.click();
    await panel.getByRole('status').getByText(/Не вдалося підтвердити запис/).waitFor();
    await submit.click();
    const trip = panel.locator('li').filter({ hasText: 'Переїзд із матеріалами' });
    await trip.waitFor();
    assert.match(await trip.textContent(), /Початковий об’єкт → Кінцевий об’єкт.*Витрату віднесено на: Початковий об’єкт/);
    assert.equal(records.size, 1);
    assert.deepEqual(calls[0], calls[1]);
    assert.equal(calls[0].p_charge_project_id, origin.id);
    assert.equal(calls[0].p_amount_cents, 38550);

    await Promise.all([
      page.waitForResponse(response => {
        const url = new URL(response.url());
        return url.pathname.endsWith('/sbuild_project_transport_history') &&
          url.searchParams.get('or')?.includes(destination.id);
      }),
      page.locator('#controlProject').selectOption(destination.id),
    ]);
    await trip.waitFor();
    page.once('dialog', dialog => dialog.accept('Помилково записаний переїзд'));
    await trip.getByRole('button', { name: 'Сторнувати переїзд' }).click();
    await trip.filter({ hasText: 'Сторновано' }).waitFor();
    assert.equal(reversals.length, 1);
    assert.equal(reversals[0].p_project_id, origin.id);
    assert.equal(reversals[0].p_amount_cents, null);
    assert.equal(reversals[0].p_reverses_entry_id, calls[0].p_id);
    assert.ok(queries.some(query => query === '(from_project_id.eq.' + destination.id + ',to_project_id.eq.' + destination.id + ')'));
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});
