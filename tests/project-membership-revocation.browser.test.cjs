const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('owner revokes one membership while the same worker remains in a second project', async () => {
  const browser = await launchBrowser();
  const id = value => '20000000-0000-4000-8000-' + String(value).padStart(12, '0');
  const actor = { id: id(1), aud: 'authenticated' };
  const first = { id: id(2), name: 'Перший об’єкт' };
  const second = { id: id(3), name: 'Другий об’єкт' };
  const worker = { member_id: id(4), full_name: 'Працівник двох об’єктів', role: 'worker' };
  const membership = new Set([first.id, second.id]);
  const calls = [];
  const overrides = new Map();
  const titles = new Map();
  let active = true;
  const statusChanges = [];
  const filingBlocks = new Map();
  const flow = await openPage(browser, ({ method, pathname, body, searchParams }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') {
      return { json: { access_token: 'mock', refresh_token: 'mock', expires_in: 3600, user: actor } };
    }
    if (pathname === '/auth/v1/user') return { json: actor };
    if (pathname.endsWith('/sbuild_profiles')) return { json: [{ full_name: 'Власник', role: 'owner', active: true }] };
    if (pathname.endsWith('/sbuild_projects')) return { json: [first, second] };
    if (pathname.endsWith('/sbuild_project_submission_candidates')) {
      const key=body.p_project_id+':'+body.p_capability;
      return {json:[{...worker,blocked:filingBlocks.get(key)??false}]};
    }
    if (pathname.endsWith('/sbuild_set_project_submission_block')) {
      assert.equal(body.p_member_id,worker.member_id);
      assert.equal(body.p_reason,'Навчання на об’єкті');
      filingBlocks.set(body.p_project_id+':'+body.p_capability,body.p_blocked);
      return {json:body.p_operation_id};
    }
    if (pathname.endsWith('/sbuild_work_report_creation_candidates')) {
      return { json: [{ ...worker, blocked: overrides.get(body.p_project_id) ?? false }] };
    }
    if (pathname.endsWith('/sbuild_set_work_report_creation_block')) {
      assert.equal(body.p_member_id, worker.member_id);
      assert.equal(body.p_project_id, first.id);
      assert.equal(body.p_reason, 'Пауза у звітах на першому об’єкті');
      overrides.set(body.p_project_id, body.p_blocked);
      return { json: body.p_operation_id };
    }
    if (pathname.endsWith('/sbuild_project_staff_titles')) {
      const id = searchParams.get('p_project_id');
      return { json: [{ ...worker, display_title: titles.get(id) ?? null }] };
    }
    if (pathname.endsWith('/sbuild_set_project_staff_title')) {
      assert.equal(body.p_project_id, first.id);
      assert.equal(body.p_member_id, worker.member_id);
      assert.equal(body.p_reason, 'Опис функції на об’єкті');
      titles.set(body.p_project_id, body.p_title);
      return { json: body.p_operation_id };
    }
    if (pathname.endsWith('/sbuild_staff_access_roster')) {
      assert.equal(searchParams.get('p_project_id'), first.id);
      return { json: [{ ...worker, active }] };
    }
    if (pathname.endsWith('/sbuild_set_staff_active')) {
      assert.equal(body.p_member_id, worker.member_id);
      statusChanges.push(body.p_active);
      active = body.p_active;
      return { json: body.p_operation_id };
    }
    if (pathname.endsWith('/sbuild_project_revocation_candidates')) {
      return { json: membership.has(body.p_project_id) ? [worker] : [] };
    }
    if (pathname.endsWith('/sbuild_revoke_project_membership')) {
      calls.push(body);
      membership.delete(body.p_project_id);
      return { json: body.p_operation_id };
    }
    if (pathname.startsWith('/rest/v1/')) return { json: [] };
  });
  try {
    const { page } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill('owner@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('[data-open=invite]').click();
    const staffTitles = page.locator('#projectStaffTitles');
    await staffTitles.locator('summary').click();
    await staffTitles.locator('[data-title-project]').selectOption(first.id);
    await staffTitles.getByLabel('Працівник').selectOption(worker.member_id);
    await staffTitles.getByLabel('Назва посади').fill('Майстер з оздоблення');
    await staffTitles.getByLabel('Причина зміни').fill('Опис функції на об’єкті');
    await staffTitles.getByRole('button', { name: 'Зберегти назву' }).click();
    await staffTitles.getByText(worker.full_name + ' · Майстер з оздоблення').waitFor();
    await staffTitles.locator('[data-title-project]').selectOption(second.id);
    await staffTitles.getByLabel('Працівник').selectOption(worker.member_id);
    assert.equal(await staffTitles.getByLabel('Назва посади').inputValue(), '');
    const permission = page.locator('#projectReportCreationPermission');
    await permission.locator('summary').click();
    await permission.locator('select[name=project]').selectOption(first.id);
    await permission.getByLabel('Працівник').selectOption(worker.member_id);
    await permission.getByLabel('Підстава зміни').fill('Пауза у звітах на першому об’єкті');
    await permission.getByRole('button', { name: 'Обмежити подання' }).click();
    await permission.getByText('Обмеження оновлено.').waitFor();
    await permission.getByRole('button', { name: 'Зняти обмеження' }).waitFor();
    await permission.locator('select[name=project]').selectOption(second.id);
    await permission.getByLabel('Працівник').selectOption(worker.member_id);
    await permission.getByRole('button', { name: 'Обмежити подання' }).waitFor();
    assert.deepEqual([...overrides], [[first.id, true]]);
    const submissions = page.locator('#projectMaterialRequestPermission');
    await submissions.locator('summary').click();
    await submissions.locator('[name=project]').selectOption(first.id);
    await submissions.locator('[name=person]').selectOption(worker.member_id);
    await submissions.getByLabel('Підстава зміни').fill('Навчання на об’єкті');
    await submissions.getByRole('button',{name:'Обмежити подання'}).click();
    await submissions.getByText('Обмеження оновлено.').waitFor();
    await submissions.getByRole('button',{name:'Зняти обмеження'}).waitFor();
    const issues=page.locator('#projectIssuePermission');
    await issues.locator('summary').click();
    await issues.locator('[name=project]').selectOption(first.id);
    await issues.locator('[name=person]').selectOption(worker.member_id);
    await issues.getByRole('button',{name:'Обмежити подання'}).waitFor();
    assert.deepEqual([...filingBlocks],[[first.id+':material_request',true]]);
    const globalAccess = page.locator('#staffGlobalAccess');
    await globalAccess.locator('summary').click();
    await globalAccess.locator('select[name=project]').selectOption(first.id);
    await globalAccess.locator('select[name=member]').selectOption(worker.member_id);
    await globalAccess.getByLabel('Причина зміни доступу').fill('Тимчасова пауза доступу');
    page.once('dialog', dialog => dialog.accept());
    await globalAccess.getByRole('button', { name: 'Вимкнути доступ', exact: true }).click();
    await globalAccess.getByText('Доступ вимкнено.', { exact: true }).waitFor();
    await globalAccess.getByLabel('Причина зміни доступу').fill('Повернення до роботи');
    page.once('dialog', dialog => dialog.accept());
    await globalAccess.getByRole('button', { name: 'Відновити доступ', exact: true }).click();
    await globalAccess.getByText('Доступ відновлено.', { exact: true }).waitFor();
    assert.deepEqual(statusChanges, [false, true]);
    const panel = page.locator('#projectMembershipRevocation');
    await panel.locator('summary').click();
    await panel.locator('select[name=project]').selectOption(first.id);
    await panel.getByLabel('Учасник').selectOption(worker.member_id);
    await panel.getByLabel('Причина відкликання').fill('Завершено роботу на першому об’єкті');
    page.once('dialog', dialog => dialog.accept());
    await panel.getByRole('button', { name: 'Відкликати доступ', exact: true }).click();
    await panel.getByText('Доступ до об’єкта відкликано.').waitFor();
    await panel.locator('select[name=project]').selectOption(second.id);
    await panel.getByLabel('Учасник').selectOption(worker.member_id);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].p_project_id, first.id);
    assert.equal(calls[0].p_member_id, worker.member_id);
    assert.equal(calls[0].p_reason, 'Завершено роботу на першому об’єкті');
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});
