const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('a foreman returns a report with a reason and its author resubmits a corrected quantity', async () => {
  const browser = await launchBrowser();
  const foreman = { id: '10000000-0000-4000-8000-000000000021', aud: 'authenticated' };
  const worker = { id: '10000000-0000-4000-8000-000000000022', aud: 'authenticated' };
  const owner = { id: '10000000-0000-4000-8000-000000000020', aud: 'authenticated' };
  const project = { id: '10000000-0000-4000-8000-000000000023', name: 'Тестове будівництво' };
  const report = { id: '10000000-0000-4000-8000-000000000024', project_id: project.id, worker_id: worker.id,
    status: 'foreman_approved', approval_route: 'two_stage', return_reason: null,
    description: 'Підготовка стіни', quantity: 10, unit: 'м²', work_date: '2026-12-01' };
  const reason = 'Відняти непідготовлену ділянку';
  const correctedDescription = 'Підготовка стіни без непідготовленої ділянки';
  const writes = [];
  let returned = false;
  const contexts = [];
  try {
    const signIn = async (actor, role) => {
      const flow = await openPage(browser, ({ method, pathname, body, searchParams }) => {
        if (method === 'POST' && pathname === '/auth/v1/token') return { json: {
          access_token: 'synthetic', refresh_token: 'synthetic', expires_in: 3600, user: actor,
        } };
        if (method === 'GET' && pathname === '/auth/v1/user') return { json: actor };
        if (method === 'POST' && pathname.endsWith('/sbuild_return_work_report')) {
          writes.push({ actor: actor.id, action: 'return', body });
          if (!returned) {
            returned = true;
            return { json: false };
          }
          report.status = 'returned';
          report.return_reason = body.p_reason;
          return { json: true };
        }
        if (method === 'POST' && pathname.endsWith('/sbuild_resubmit_work_report')) {
          writes.push({ actor: actor.id, action: 'resubmit', body });
          report.status = 'submitted';
          report.return_reason = null;
          report.description = body.p_description;
          report.quantity = body.p_quantity;
          return { json: true };
        }
        if (method === 'POST' && pathname.endsWith('/sbuild_can_finalize_work_report')) return { json: false };
        if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
          if (pathname.endsWith('/sbuild_profiles')) return { json: [{ full_name: 'QA', role, active: true }] };
          if (pathname.endsWith('/sbuild_projects')) return { json: [project] };
          if (pathname.endsWith('/sbuild_work_report_history')) {
            assert.equal(role, 'owner');
            assert.equal(searchParams.get('report_id'), 'eq.' + report.id);
            return { json: [
              { id: 3, action: 'update', recorded_at: '2026-12-01T13:00:00Z', actor_id: worker.id,
                changes: { quantity: { before: 10, after: 8.5 } } },
              { id: 2, action: 'update', recorded_at: '2026-12-01T12:00:00Z', actor_id: foreman.id,
                changes: { return_reason: { before: null, after: reason } } }
            ] };
          }
          if (pathname.endsWith('/sbuild_work_reports') && !searchParams.has('or')) {
            return { json: [{ ...report }] };
          }
          return { json: [] };
        }
      });
      contexts.push(flow);
      const { page } = flow;
      await page.goto(siteOrigin + '/app.html');
      await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
      await page.locator('#email').fill(role + '@example.invalid');
      await page.locator('#password').fill('mock-password');
      await page.locator('#login button').first().click();
      await page.locator('nav [data-tab=reports]').click();
      await page.locator('#reports summary').filter({ hasText: /^Звіти та погодження$/ }).click();
      return { page, list: page.locator('#reportList') };
    };

    const supervisor = await signIn(foreman, 'foreman');
    const returnButton = supervisor.list.getByRole('button', { name: 'Повернути з причиною' });
    await returnButton.waitFor();
    supervisor.page.once('dialog', dialog => dialog.accept('   '));
    await returnButton.click();
    assert.deepEqual(writes, []);
    supervisor.page.once('dialog', dialog => dialog.accept('  ' + reason + '  '));
    await returnButton.click();
    await supervisor.page.locator('#status').getByText(/Стан звіту змінився/).waitFor({ state: 'attached' });
    assert.equal(report.status, 'foreman_approved');
    supervisor.page.once('dialog', dialog => dialog.accept(reason));
    await returnButton.click();
    await supervisor.list.getByText('Причина повернення: ' + reason, { exact: true }).waitFor();
    assert.equal(await supervisor.list.getByRole('button', { name: 'Подати виправлення' }).count(), 0);

    const author = await signIn(worker, 'worker');
    await author.list.getByText('Причина повернення: ' + reason, { exact: true }).waitFor();
    const correction = author.list.getByRole('button', { name: 'Подати виправлення' });
    const correctionInputs = [correctedDescription, '8,5'];
    const prompts = [];
    const answerCorrection = async dialog => {
      prompts.push(dialog.message());
      await dialog.accept(correctionInputs.shift());
    };
    author.page.on('dialog', answerCorrection);
    await correction.click();
    await author.list.getByText(/Підготовка стіни без непідготовленої ділянки · 8[.,]5 м².*Подано на погодження/).waitFor();
    author.page.off('dialog', answerCorrection);
    assert.deepEqual(prompts, ['Виправлений опис', 'Виправлений обсяг']);
    assert.equal(await author.list.getByText('Причина повернення: ' + reason, { exact: true }).count(), 0);
    assert.equal(await correction.count(), 0);
    assert.deepEqual(writes, [
      { actor: foreman.id, action: 'return', body: { p_report_id: report.id, p_reason: reason } },
      { actor: foreman.id, action: 'return', body: { p_report_id: report.id, p_reason: reason } },
      { actor: worker.id, action: 'resubmit', body: {
        p_report_id: report.id, p_description: correctedDescription, p_quantity: 8.5,
      } },
    ]);
    assert.equal(await author.list.getByText('Журнал звіту', { exact: true }).count(), 0);
    const director = await signIn(owner, 'owner');
    await director.list.getByText('Журнал звіту', { exact: true }).click();
    await director.list.getByText('10 → 8.5', { exact: true }).waitFor();
    await director.list.getByText('— → ' + reason, { exact: true }).waitFor();
    for (const flow of contexts) flow.assertClean();
  } finally {
    for (const flow of contexts) await flow.context.close();
    await browser.close();
  }
});
