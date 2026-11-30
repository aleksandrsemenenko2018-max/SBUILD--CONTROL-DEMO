const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('manager registers, assigns and reviews a defect within the selected project', async () => {
  const browser = await launchBrowser();
  const actor = { id: '10000000-0000-4000-8000-000000000001', aud: 'authenticated' };
  const project = { id: '10000000-0000-4000-8000-000000000002', name: 'Тестовий об’єкт', status: 'active' };
  const zone = { id: '10000000-0000-4000-8000-000000000003', name: 'Кімната' };
  const person = { user_id: '10000000-0000-4000-8000-000000000004', full_name: 'Виконавець' };
  const writes = [];
  let defect;
  const flow = await openPage(browser, ({ method, pathname, body }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') {
      return { json: { access_token: 'test', refresh_token: 'test', expires_in: 3600, user: actor } };
    }
    if (method === 'GET' && pathname === '/auth/v1/user') return { json: actor };
    if (method === 'POST' && pathname.endsWith('/sbuild_work_assignment_roster')) return { json: [person] };
    if (method === 'POST' && pathname.endsWith('/sbuild_open_quality_defect')) {
      writes.push(body);
      defect = { id: body.p_defect_id, title: body.p_title, description: body.p_description, status: 'opened', revision: 1 };
      return { json: defect.id };
    }
    if (method === 'POST' && pathname.endsWith('/sbuild_assign_quality_defect')) {
      writes.push(body);
      defect = { ...defect, assigned_to: body.p_assigned_to, status: 'remediated', revision: 3, resolution: 'Виконано у тесті' };
      return { json: 2 };
    }
    if (method === 'POST' && pathname.endsWith('/sbuild_review_quality_defect')) {
      writes.push(body);
      defect = { ...defect, status: 'accepted', revision: 4 };
      return { json: 4 };
    }
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
      if (pathname.endsWith('/sbuild_profiles')) return { json: [{ full_name: 'Директор', role: 'owner', active: true }] };
      if (pathname.endsWith('/sbuild_projects')) return { json: [project] };
      if (pathname.endsWith('/sbuild_zones')) return { json: [zone] };
      if (pathname.endsWith('/sbuild_quality_defects')) return { json: defect ? [defect] : [] };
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
    await page.locator('[data-open="finance"]').click();
    const panel = page.locator('#qualityDefects');
    await panel.locator('summary').click();
    await panel.locator('[name=zone]').selectOption(zone.id);
    await panel.locator('[name=title]').fill('Нерівна основа');
    await panel.locator('[name=description]').fill('Зафіксовано під час перевірки');
    await panel.getByRole('button', { name: 'Зареєструвати дефект' }).click();
    await panel.getByLabel('Призначити виконавця').selectOption(person.user_id);
    await panel.getByRole('button', { name: 'Призначити виконавця' }).click();
    await panel.getByLabel('Прийняти виправлення').fill('Перевірено');
    await panel.getByRole('button', { name: 'Прийняти виправлення' }).click();
    await panel.getByText('Нерівна основа · Прийнято').waitFor();
    assert.equal(writes[0].p_project_id, project.id);
    assert.equal(writes[1].p_expected_revision, 1);
    assert.equal(writes[2].p_expected_revision, 3);
    assert.equal(writes[2].p_accept, true);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});
