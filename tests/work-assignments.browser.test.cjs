const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

const projectId = '00000000-0000-4000-8000-000000000100';
const buildingZone = '00000000-0000-4000-8000-000000000200';
const roomZone = '00000000-0000-4000-8000-000000000201';
const workerId = '00000000-0000-4000-8000-000000000301';
const managerId = '00000000-0000-4000-8000-000000000302';
const assignmentId = '00000000-0000-4000-8000-000000000401';
const reportId = '00000000-0000-4000-8000-000000000501';
const assignmentPath = '/rest/v1/sbuild_work_assignments';
const zones = [
  { id: buildingZone, name: 'Поверх 2', parent_id: null },
  { id: roomZone, name: 'Кімната 5', parent_id: buildingZone },
];
const report = { id: reportId, zone_id: roomZone, description: 'Повторне шпаклювання', work_date: '2026-11-26' };
const title = 'Шпаклювання стіни';
const instruction = 'Використати схвалену технологічну карту об’єкта. Перевірити основу перед початком.';
const assignment = {
  id: assignmentId, title, status: 'assigned', project_id: projectId, zone_id: roomZone,
  assigned_to: workerId, due_on: '2026-11-30', report_id: null,
};

async function openRolePanel(role, requests, check, {
  tab = 'reports', panelSelector = '#sbuildAssignments',
} = {}) {
  const browser = await launchBrowser();
  const worker = role === 'worker';
  const user = {
    id: worker ? workerId : managerId,
    email: 'assignment-test@example.invalid',
    aud: 'authenticated',
    role: 'authenticated',
    app_metadata: {},
    user_metadata: {},
    created_at: '2026-11-26T00:00:00Z',
  };
  const profile = { user_id: user.id, full_name: 'Тестовий користувач', role, active: true };
  try {
    const { page, context, assertClean } = await openPage(browser, request => {
      const { method, pathname, searchParams } = request;
      const response = requests(request);
      if (response) return response;
      if (method === 'POST' && pathname === '/auth/v1/token') {
        return { json: { user, access_token: 'assignment-token', refresh_token: 'assignment-refresh',
          expires_in: 3600, token_type: 'bearer' } };
      }
      if (method !== 'GET') return;
      switch (pathname) {
        case '/auth/v1/user': return { json: user };
        case '/rest/v1/sbuild_projects': return { json: [{ id: projectId, name: 'Тестовий об’єкт' }] };
        case '/rest/v1/sbuild_zones': return { json: zones };
        case '/rest/v1/sbuild_profiles': return { json: [profile] };
        case '/rest/v1/sbuild_work_reports': return { json: searchParams.has('worker_id') ? [report] : [] };
        default: if (pathname.startsWith('/rest/v1/')) return { json: [] };
      }
    });
    try {
      await page.goto(`${siteOrigin}/app.html`);
      await page.waitForFunction(() => typeof document.getElementById('login').onsubmit === 'function');
      await page.locator('#email').fill(user.email);
      await page.locator('#password').fill('mock-assignment-password');
      await page.locator('#login button').first().click();
      await page.locator('#identity').filter({ hasText: 'Тестовий користувач' }).waitFor({ state: 'attached' });
      await page.locator(`nav button[data-tab="${tab}"]`).click();
      const panel = page.locator(panelSelector);
      await panel.locator('summary').first().click();
      await check(panel, page);
      assertClean();
    } finally {
      await context.close();
    }
  } finally {
    await browser.close();
  }
}

test('foreman creates an assignment on the older schema using the roster and full zone path', async () => {
  let task;
  let generated;
  await openRolePanel('foreman', ({ method, pathname, body, searchParams }) => {
    if (method === 'POST' && pathname === '/rest/v1/rpc/sbuild_work_assignment_roster') {
      assert.equal(body.p_project_id, projectId);
      return { json: [{ user_id: workerId, full_name: 'Тестовий виконавець' }] };
    }
    if (pathname !== assignmentPath) return;
    if (method === 'GET') {
      assert.equal(searchParams.get('project_id'), 'eq.' + projectId);
      const columns = searchParams.get('select').split(',');
      const missing = ['predecessor_assignment_id', 'priority'].find(field => columns.includes(field));
      if (missing) return { status: 400, json: { code: '42703', message: 'column ' + missing + ' does not exist' } };
      return { json: task ? [task] : [] };
    }
    if (method === 'POST') {
      assert.deepEqual(body, {
        assigned_to: workerId, due_on: null, project_id: projectId, title, zone_id: roomZone,
        instruction_text: generated,
      });
      task = { ...assignment, due_on: null, instruction_text: generated };
      return { status: 201, json: null };
    }
  }, async panel => {
    const form = panel.locator('form');
    await form.getByLabel('Назва роботи').fill(title);
    await form.getByLabel('Технологія виконання роботи').fill(instruction);
    await form.getByLabel('Пам’ятка за видом роботи').selectOption('concrete.work');
    await form.getByRole('button', { name: 'Додати пам’ятку до інструкції' }).click();
    generated = await form.getByLabel('Технологія виконання роботи').inputValue();
    assert.ok(generated.startsWith(instruction));
    assert.match(generated, /Пам’ятка · Бетонні роботи.*Перевірити опалубку та армування за проєктом/su);
    await form.getByLabel('Зона').selectOption({ label: 'Поверх 2 / Кімната 5' });
    await form.getByLabel('Виконавець').selectOption({ label: 'Тестовий виконавець' });
    assert.equal(await form.getByLabel('Терміновість').isVisible(), false);
    await form.getByRole('button', { name: 'Призначити роботу' }).click();
    await panel.locator('#assignmentList').getByText(title, { exact: true }).waitFor();
    await panel.getByText('Завдання створено.', { exact: true }).waitFor();
  });
});

test('worker starts an assignment and attaches their submitted report', async () => {
  let task = { ...assignment };
  const updates = [];
  const otherProjectId = '00000000-0000-4000-8000-000000000110';
  let holdZones = false;
  let markLoad, releaseLoad;
  const loadingZones = new Promise(resolve => { markLoad = resolve; });
  const heldZones = new Promise(resolve => { releaseLoad = resolve; });
  await openRolePanel('worker', ({ method, pathname, body, searchParams }) => {
    if (method === 'GET' && pathname === '/rest/v1/sbuild_projects') {
      return { json: [{ id: projectId, name: 'Тестовий об’єкт' }, { id: otherProjectId, name: 'Інший об’єкт' }] };
    }
    if (method === 'GET' && pathname === '/rest/v1/sbuild_zones') {
      if (searchParams.get('project_id') === 'eq.' + otherProjectId) return { json: [] };
      if (holdZones) {
        holdZones = false;
        markLoad();
        return heldZones.then(() => ({ json: zones }));
      }
    }
    if (pathname !== assignmentPath) return;
    if (method === 'GET') return { json: [task] };
    if (method === 'PATCH') {
      assert.equal(searchParams.get('id'), 'eq.' + assignmentId);
      assert.equal(searchParams.get('project_id'), 'eq.' + projectId);
      assert.equal(searchParams.get('status'), 'eq.' + task.status);
      updates.push(body);
      task = { ...task, ...body };
      return { json: [{ id: assignmentId }] };
    }
  }, async (panel, page) => {
    await panel.getByRole('button', { name: 'Почати роботу' }).click();
    assert.equal(await panel.locator('form').isVisible(), false);
    assert.equal(await panel.getByRole('button', { name: 'Скасувати завдання' }).count(), 0);
    await page.getByText('＋ Новий звіт', { exact: true }).click();
    const reportForm = page.locator('#reportForm');
    const reportProject = reportForm.locator('#reportProject');
    const description = reportForm.locator('[name=description]');
    const quantity = reportForm.locator('[name=quantity]');
    const createReport = panel.getByRole('button', { name: 'Створити звіт' });
    await reportProject.selectOption(otherProjectId);
    await description.fill('Чернетка іншого об’єкта');
    await quantity.fill('12');
    await reportForm.locator('[name=worker_rate]').fill('25');
    await reportForm.locator('#reportDraftSave').click();
    await reportForm.getByText(/збережено/).waitFor();

    const previousRow = await panel.locator('#assignmentList').getByText(title, { exact: true }).elementHandle();
    await panel.locator('summary').first().click();
    await page.waitForFunction(row => !row.isConnected, previousRow);
    await createReport.waitFor();
    holdZones = true;
    try {
      await createReport.click();
      await loadingZones;
      assert.equal(await quantity.inputValue(), '');
      assert.equal(await reportForm.locator('[name=worker_rate]').inputValue(), '');
      await page.getByText('＋ Новий звіт', { exact: true }).click();
      await reportProject.selectOption(otherProjectId);
      await description.fill('Новий текст іншого об’єкта');
      await quantity.fill('8');
    } finally {
      releaseLoad();
    }
    await page.waitForFunction(() => {
      const button = [...document.querySelectorAll('#assignmentList button')]
        .find(button => button.textContent === 'Створити звіт');
      return button && !button.disabled;
    });
    assert.equal(await description.inputValue(), 'Новий текст іншого об’єкта');
    assert.equal(await quantity.inputValue(), '8');
    assert.equal(await reportProject.inputValue(), otherProjectId);
    await reportForm.locator('#reportDraftRestore').click();
    await reportForm.getByText(/Чернетку відновлено/).waitFor();
    assert.equal(await description.inputValue(), 'Чернетка іншого об’єкта');
    assert.equal(await quantity.inputValue(), '12');

    await panel.locator('summary').first().click();
    await createReport.click();
    await page.waitForFunction(expected => document.querySelector('#reportForm [name=description]').value === expected, title);
    await reportForm.waitFor({ state: 'visible' });
    assert.equal(await reportForm.locator('#reportProject').inputValue(), projectId);
    assert.equal(await reportForm.locator('#reportZone').inputValue(), roomZone);
    assert.equal(await reportForm.locator('[name="description"]').inputValue(), title);
    await panel.locator('summary').first().click();
    await panel.getByRole('button', { name: 'Додати звіт до завдання' }).click();
    await panel.getByText(/Звіт подано/).waitFor();
    assert.deepEqual(updates, [
      { status: 'in_progress', report_id: null },
      { status: 'submitted', report_id: reportId },
    ]);

    assert.equal(await page.locator('#assignmentProject').inputValue(), projectId);
  });
});

test('manager reads report approval status and assignment history', async () => {
  await openRolePanel('owner', ({ method, pathname, searchParams }) => {
    if (method === 'POST' && pathname === '/rest/v1/rpc/sbuild_work_assignment_roster') {
      return { json: [{ user_id: workerId, full_name: 'Тестовий виконавець' }] };
    }
    if (method === 'GET' && pathname === assignmentPath) {
      return { json: [{ ...assignment, status: 'submitted', report_id: reportId, report: { status: 'foreman_approved' } }] };
    }
    if (method === 'GET' && pathname === '/rest/v1/sbuild_work_assignment_events') {
      assert.equal(searchParams.get('assignment_id'), 'eq.' + assignmentId);
      return { json: [{ id: 1, old_status: 'in_progress', new_status: 'submitted', changed_at: '2026-11-26T01:00:00Z' }] };
    }
  }, async panel => {
    await panel.getByText(/Погоджено виконробом/).waitFor();
    await panel.getByText('Історія завдання', { exact: true }).click();
    await panel.getByText(/У роботі → Звіт подано/).waitFor();
    assert.equal(await panel.getByRole('button', { name: 'Скасувати завдання' }).count(), 0);
  });
});

const hierarchyPanel = { tab: 'projects', panelSelector: '#sbuildZoneHierarchy' };
const zonesPath = '/rest/v1/sbuild_zones';

test('foreman creates a floor, room, segment and subsegments and renames the room in place', async () => {
  const tree = [{ id: 'legacy', name: 'Стара зона', parent_id: null, kind: null }];
  const writes = [];
  await openRolePanel('foreman', ({ method, pathname, searchParams, body }) => {
    if (pathname !== zonesPath) return;
    if (method === 'GET' && searchParams.get('select')?.includes('kind')) {
      assert.equal(searchParams.get('project_id'), 'eq.' + projectId);
      return { json: tree };
    }
    if (method === 'POST') {
      writes.push(body);
      const zone = { ...body, id: 'typed-' + tree.length };
      tree.push(zone);
      return { status: 201, json: [{ id: zone.id }] };
    }
    if (method === 'PATCH') {
      writes.push(body);
      assert.equal(searchParams.get('id'), 'eq.typed-2');
      assert.equal(searchParams.get('project_id'), 'eq.' + projectId);
      tree.find(zone => zone.id === 'typed-2').name = body.name;
      return { json: [{ id: 'typed-2' }] };
    }
  }, async panel => {
    const form = panel.locator('form');
    await form.getByLabel('Назва', { exact: true }).fill('Поверх 1');
    await form.getByRole('button', { name: 'Додати зону' }).click();
    await panel.getByText('Поверх · Поверх 1', { exact: true }).waitFor();

    await form.getByLabel('Рівень').selectOption('room');
    await form.getByLabel('Батьківська зона').selectOption({ label: 'Поверх 1' });
    await form.getByLabel('Назва', { exact: true }).fill('Кімната 10');
    await form.getByRole('button', { name: 'Додати зону' }).click();
    await panel.getByText('Приміщення · Кімната 10', { exact: true }).waitFor();

    await form.getByLabel('Рівень').selectOption('segment');
    await form.getByLabel('Батьківська зона').selectOption({ label: 'Поверх 1 / Кімната 10' });
    await form.getByLabel('Сегмент', { exact: true }).selectOption('A');
    await form.getByRole('button', { name: 'Додати зону' }).click();
    await panel.getByText('Сегмент · A', { exact: true }).waitFor();

    for (const label of ['A1', 'A2', 'A3']) {
      await form.getByLabel('Рівень').selectOption('subsegment');
      await form.getByLabel('Батьківська зона').selectOption({ label: 'Поверх 1 / Кімната 10 / A' });
      await form.getByLabel('Підділянка', { exact: true }).selectOption(label);
      await form.getByRole('button', { name: 'Додати зону' }).click();
      await panel.getByText('Підділянка · ' + label, { exact: true }).waitFor();
    }
    assert.equal(await panel.getByRole('button', { name: 'Перейменувати A', exact: true }).count(), 0);

    await panel.getByRole('button', { name: 'Перейменувати Кімната 10' }).click();
    assert.equal(await form.getByLabel('Батьківська зона').isDisabled(), true);
    await form.getByLabel('Назва', { exact: true }).fill('Кімната 11');
    await form.getByRole('button', { name: 'Зберегти назву' }).click();
    const roomName = panel.getByText('Приміщення · Кімната 11', { exact: true });
    await roomName.locator('..').getByText('Сегмент · A', { exact: true }).waitFor();
    await panel.getByText('Існуючі зони без типу', { exact: true }).click();
    await panel.getByText('Стара зона', { exact: true }).waitFor();
    assert.deepEqual(writes, [
      { project_id: projectId, parent_id: null, name: 'Поверх 1', kind: 'floor' },
      { project_id: projectId, parent_id: 'typed-1', name: 'Кімната 10', kind: 'room' },
      { project_id: projectId, parent_id: 'typed-2', name: 'A', kind: 'segment' },
      ...['A1', 'A2', 'A3'].map(name => ({ project_id: projectId, parent_id: 'typed-3', name, kind: 'subsegment' })),
      { name: 'Кімната 11' },
    ]);
  }, hierarchyPanel);
});

test('worker can browse the project hierarchy with no change controls', async () => {
  await openRolePanel('worker', ({ method, pathname, searchParams }) => {
    if (method === 'GET' && pathname === zonesPath && searchParams.get('select')?.includes('kind')) {
      return { json: [
        { id: buildingZone, name: 'Поверх 2', parent_id: null, kind: 'floor' },
        { id: roomZone, name: 'Кімната 5', parent_id: buildingZone, kind: 'room' },
      ] };
    }
  }, async panel => {
    await panel.getByText('Приміщення · Кімната 5', { exact: true }).waitFor();
    assert.equal(await panel.locator('form').isVisible(), false);
    assert.equal(await panel.getByRole('button', { name: /^Перейменувати/ }).count(), 0);
  }, hierarchyPanel);
});

test('worker links a specialty checklist to their report and inherits its zone', async () => {
  const qualityPath = '/rest/v1/sbuild_quality_checklists';
  const finalReportId = '00000000-0000-4000-8000-000000000502';
  const checklistTitle = 'Контроль бетонування';
  const photoId = '00000000-0000-4000-8000-000000000503';
  const links = [];
  let saved;
  await openRolePanel('worker', ({ method, pathname, searchParams, body }) => {
    if (pathname === '/rest/v1/sbuild_work_reports' &&
        method === 'GET' && searchParams.get('select') === 'id,description,zone_id,status,work_date,worker_id') {
      assert.equal(searchParams.get('project_id'), 'eq.' + projectId);
      return { json: [
        { ...report, status: 'submitted' },
        { ...report, id: finalReportId, status: 'owner_approved', description: 'Закритий звіт' },
      ] };
    }
    if (pathname.endsWith('/sbuild_work_photos')) {
      assert.equal(searchParams.get('report_id'), 'eq.' + reportId);
      return { json: [{ id: photoId, stage: 'after', note: 'Приватний кадр' }] };
    }
    if (pathname.endsWith('/sbuild_checklist_item_photos')) return { json: links };
    if (pathname.endsWith('/sbuild_link_checklist_item_photo')) {
      assert.deepEqual(body, { p_checklist_id: 'checklist', p_item_number: 1, p_photo_id: photoId });
      links.push({ item_number: 1, photo_id: photoId });
      return { json: true };
    }
    if (pathname !== qualityPath) return;
    if (method === 'GET') return { json: saved ? [{ ...saved, id: 'checklist' }] : [] };
    if (method === 'POST') {
      saved = body;
      return { status: 201, json: null };
    }
  }, async panel => {
    const form = panel.locator('#controlQualityForm');
    const workReport = form.locator('#qualityReport');
    await workReport.selectOption(reportId);
    assert.equal(await workReport.locator('option').count(), 2);
    assert.equal(await form.locator('#qualityZone').inputValue(), roomZone);
    assert.equal(await form.locator('#qualityZone').isDisabled(), true);
    await form.getByLabel('Спеціальність').selectOption('concrete');
    await form.getByLabel('Назва перевірки').fill(checklistTitle);
    await form.getByRole('button', { name: 'Створити чекліст' }).click();
    const result = panel.locator('#controlQuality');
    await result.getByText('Звіт: ' + report.description, { exact: true }).waitFor();
    assert.equal(saved.project_id, projectId);
    assert.equal(saved.zone_id, roomZone);
    assert.equal(saved.report_id, reportId);
    assert.equal(saved.title, checklistTitle);
    assert.equal(saved.specialty, 'concrete');
    assert.equal(saved.created_by, workerId);
    assert.ok(saved.items.length > 0 && saved.items.every(item => !item.done));
    assert.equal(await result.getByRole('button', { name: 'Погодити якість' }).count(), 0);
    await result.getByText('Фото за пунктами чекліста', { exact: true }).click();
    await result.getByLabel('Фото цього звіту').selectOption(photoId);
    await result.getByRole('button', { name: 'Прив’язати фото' }).click();
    await result.locator('ol li').filter({ hasText: 'Приватний кадр' }).waitFor();
  }, { panelSelector: '#sbuildControlAnalytics' });
});

test('floor and facade checklists persist their trade-specific inspection items', async () => {
  const qualityPath = '/rest/v1/sbuild_quality_checklists';
  const saved = [];
  await openRolePanel('worker', ({ method, pathname, body }) => {
    if (pathname !== qualityPath) return;
    if (method === 'GET') return { json: saved };
    if (method === 'POST') {
      saved.push({ ...body, id: 'trade-checklist-' + saved.length });
      return { status: 201, json: null };
    }
  }, async panel => {
    const form = panel.locator('#controlQualityForm');
    const result = panel.locator('#controlQuality');
    for (const [specialty, title, inspection] of [
      ['flooring', 'Контроль підлоги', /деформаційні й крайові шви/],
      ['facade', 'Контроль фасаду', /армування кутів і прорізів/]
    ]) {
      await form.getByLabel('Спеціальність').selectOption(specialty);
      await form.getByLabel('Назва перевірки').fill(title);
      await form.getByRole('button', { name: 'Створити чекліст' }).click();
      await result.getByText(title + ' · Чернетка', { exact: true }).waitFor();
      const checklist = saved.find(item => item.specialty === specialty);
      assert.equal(checklist.project_id, projectId);
      assert.equal(checklist.created_by, workerId);
      assert.equal(checklist.status, 'draft');
      assert.ok(checklist.items.every(item => item.done === false));
      assert.ok(checklist.items.some(item => inspection.test(item.text)));
      await result.getByRole("checkbox", { name: inspection }).waitFor();
    }
  }, { panelSelector: '#sbuildControlAnalytics' });
});

test('assignee must acknowledge the issued instruction before starting work', async () => {
  let task = { ...assignment, instruction_text: instruction };
  let acknowledgementCount = 0;
  let starts = 0;
  await openRolePanel('worker', ({ method, pathname, body }) => {
    if (method === 'POST' && pathname === '/rest/v1/sbuild_work_assignment_acknowledgements') {
      assert.deepEqual(body, { assignment_id: assignmentId });
      acknowledgementCount += 1;
      task = { ...task, acknowledgement: { acknowledged_at: '2026-11-28T00:04:00Z' } };
      return { status: 201, json: null };
    }
    if (pathname !== assignmentPath) return;
    if (method === 'GET') return { json: [task] };
    if (method === 'PATCH') {
      assert.equal(acknowledgementCount, 1);
      assert.deepEqual(body, { status: 'in_progress', report_id: null });
      starts += 1;
      task = { ...task, ...body };
      return { json: [{ id: assignmentId }] };
    }
  }, async panel => {
    const technology = panel.getByText('Технологія виконання', { exact: true });
    await technology.click();
    await panel.getByText(instruction, { exact: true }).waitFor();
    const start = panel.getByRole('button', { name: 'Почати роботу' });
    assert.equal(await start.count(), 0);
    await panel.getByRole('button', { name: 'Підтвердити ознайомлення' }).click();
    await start.waitFor();
    await technology.click();
    await panel.getByText(/Ознайомлення підтверджено/).waitFor();
    await start.click();
    await panel.getByRole('button', { name: 'Створити звіт' }).waitFor();
    assert.equal(starts, 1);
    assert.equal(acknowledgementCount, 1);
  });
});

const photoPanel = { panelSelector: '#sbuildPhotos' };
const photoRulesPath = '/rest/v1/sbuild_work_photo_requirements';
const photoRpcPath = '/rest/v1/rpc/sbuild_set_work_photo_requirements';
const defaultPhotoRules = { required_before: true, required_after: true, hidden_work: false, requires_recheck: false };

function photoReportMock({ method, pathname, searchParams }) {
  if (method === 'GET' && pathname === '/rest/v1/sbuild_work_reports' &&
      searchParams.get('select')?.startsWith('id,zone_id,description,work_date,status')) {
    assert.equal(searchParams.get('project_id'), 'eq.' + projectId);
    return { json: [{ ...report, status: 'submitted' }] };
  }
}

test('foreman updates the default photo requirements through the scoped RPC', async () => {
  let rules = { ...defaultPhotoRules };
  let changed = 0;
  await openRolePanel('foreman', request => {
    const { method, pathname, searchParams, body } = request;
    if (method === 'GET' && pathname === photoRulesPath) {
      assert.equal(searchParams.get('report_id'), 'eq.' + reportId);
      return { json: [rules] };
    }
    if (method === 'POST' && pathname === photoRpcPath) {
      assert.deepEqual(body, {
        p_report_id: reportId, p_required_before: true, p_required_after: true,
        p_hidden_work: true, p_requires_recheck: true,
      });
      rules = { ...rules, hidden_work: true, requires_recheck: true };
      changed += 1;
      return { json: null };
    }
    return photoReportMock(request);
  }, async panel => {
    await panel.locator('#photoReport').selectOption(reportId);
    const form = panel.locator('#photoRulesForm');
    await form.waitFor({ state: 'visible' });
    const recheck = form.getByRole('checkbox', { name: 'Повторне фото наступного спеціаліста' });
    assert.equal(await recheck.isDisabled(), true);
    await form.getByRole('checkbox', { name: /Приховані роботи/ }).check();
    await recheck.check();
    await form.getByRole('button', { name: 'Зберегти вимоги' }).click();
    await panel.getByText(/Вимоги збережено/).waitFor();
    assert.equal(changed, 1);
    assert.equal(await recheck.isChecked(), true);
  }, photoPanel);
});

test('foreman can change the audited during-work photo requirement on an upgraded schema', async () => {
  let required = true;
  const settings = [];
  let subjects = [];
  await openRolePanel('foreman', request => {
    const { method, pathname, body } = request;
    if (pathname.endsWith('/sbuild_work_photo_subject_requirements')) return { json: [{ subjects }] };
    if (pathname.endsWith('/sbuild_set_work_photo_subject_requirements')) {
      assert.deepEqual(body, { p_report_id: reportId, p_subjects: ['waterproofing'] });
      subjects = body.p_subjects;
      return { json: null };
    }
    if (method === 'GET' && pathname === photoRulesPath) {
      return { json: [{ ...defaultPhotoRules, required_during: required }] };
    }
    if (method === 'POST' && pathname === photoRpcPath) {
      settings.push(body);
      required = body.p_required_during;
      return { json: null };
    }
    return photoReportMock(request);
  }, async panel => {
    await panel.locator('#photoReport').selectOption(reportId);
    const form = panel.locator('#photoRulesForm');
    const during = form.getByRole('checkbox', { name: /Фото «у процесі»/ });
    await during.waitFor();
    assert.equal(await during.isChecked(), true);
    await panel.getByText(/У процесі: обов’язкове, ще немає/).waitFor();
    await during.uncheck();
    await form.getByRole('button', { name: 'Зберегти вимоги' }).click();
    await panel.getByText(/Вимоги збережено/).waitFor();
    assert.deepEqual(settings, [{
      p_report_id: reportId, p_required_before: true, p_required_after: true,
      p_hidden_work: false, p_requires_recheck: false, p_required_during: false,
    }]);
    await panel.getByText(/У процесі: ні/).waitFor();
    const trade = panel.locator('#photoSubjectRulesForm');
    await trade.getByRole('checkbox', { name: 'Гідроізоляція' }).check();
    await trade.getByRole('button', { name: 'Зберегти види обов’язкових фото' }).click();
    await panel.getByText('Потрібні фото перед закриттям: Гідроізоляція', { exact: true }).waitFor();
  }, photoPanel);
});

test('worker can view report photos and cannot change their approval requirements', async () => {
  await openRolePanel('worker', request => {
    if (request.method === 'GET' && request.pathname === photoRulesPath) {
      return { json: [defaultPhotoRules] };
    }
    return photoReportMock(request);
  }, async panel => {
    await panel.locator('#photoReport').selectOption(reportId);
    await panel.getByText(/Фото: 0/).waitFor();
    assert.equal(await panel.getByRole('button', { name: 'Зберегти вимоги' }).count(), 0);
    await panel.locator('#photoUploadForm').waitFor({ state: 'visible' });
  }, photoPanel);
});

test('worker uploads an allowed photo once and retries its report registration', async () => {
  const confirmedPhotoId = '00000000-0000-4000-8000-000000000091';
  const registerPath = '/rest/v1/rpc/sbuild_register_work_photo_v2';
  const objectPrefix = '/storage/v1/object/sbuild-work-photos/';
  const picture = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2VcAAAAASUVORK5CYII=',
    'base64',
  );
  let uploads = 0;
  const registrations = [];
  const measurements = [];
  let reportStatus = 'submitted';
  let measurementWrites = 0;
  let photo;
  await openRolePanel('worker', request => {
    const { method, pathname, body, contentType, rawBody, searchParams } = request;
    if (method === 'POST' && pathname.startsWith(objectPrefix)) {
      uploads += 1;
      const path = pathname.slice(objectPrefix.length);
      assert.match(path, new RegExp('^' + projectId + '/' + reportId + '/[0-9a-f-]{36}\\.png$'));
      assert.match(contentType, /^multipart\/form-data/);
      assert.ok(rawBody.includes(picture));
      return { json: { Key: 'sbuild-work-photos/' + path, Id: confirmedPhotoId } };
    }
    if (method === 'POST' && pathname === registerPath) {
      registrations.push(body);
      assert.equal(body.p_report_id, reportId);
      assert.equal(body.p_stage, 'hidden_before_close');
      assert.equal(body.p_note, '');
      assert.equal(body.p_subject, 'electrical_wiring');
      if (registrations.length === 1) return { status: 503, json: { message: 'Повторіть збереження' } };
      photo = { id: confirmedPhotoId, stage: body.p_stage, evidence_subject: body.p_subject, storage_path: body.p_storage_path };
      return { json: photo.id };
    }
    if (pathname.startsWith('/storage/v1/object/sign/sbuild-work-photos/')) {
      if (method === 'POST') return { json: { signedURL: pathname.replace('/storage/v1', '') + '?token=test' } };
      if (method === 'GET') return { contentType: 'image/png', body: picture };
    }
    if (pathname.endsWith('/sbuild_private_work_photo_context')) {
      assert.equal(searchParams.get('p_photo_id'), confirmedPhotoId);
      return { json: [{ photo_id: confirmedPhotoId, project_id: projectId, report_id: reportId,
        room_name: 'Кімната 1', assignment_title: 'Монтаж' }] };
    }
    if (pathname.endsWith('/sbuild_work_photo_measurements')) return { json: measurements };
    if (pathname.endsWith('/sbuild_record_work_photo_measurement')) {
      measurementWrites += 1;
      assert.equal(body.p_photo_id, confirmedPhotoId);
      assert.equal(body.p_value, 2.125);
      assert.equal(body.p_unit, 'm');
      measurements.push({ photo_id: body.p_photo_id, label: body.p_label, value: body.p_value, unit: body.p_unit });
      return { json: body.p_id };
    }
    if (method === 'GET' && pathname.endsWith('/sbuild_private_project_photo_archive')) {
      assert.equal(searchParams.get('p_project_id'), projectId);
      assert.equal(searchParams.get('p_start'), '2026-11-01');
      assert.equal(searchParams.get('p_end'), '2026-11-30');
      return { json: [{ ...photo, report_id: reportId, created_at: '2026-11-15T12:00:00Z' }] };
    }
    if (method === 'GET' && pathname.endsWith('/sbuild_my_hidden_photo_reminders')) {
      return { json: photo ? [] : [{ report_id: reportId, message: 'Потрібне фото прихованих робіт' }] };
    }
    if (method === 'GET' && pathname === '/rest/v1/sbuild_work_photos') {
      return { json: photo ? [photo] : [] };
    }
    const photoReports = photoReportMock(request);
    if (photoReports) return { json: [{ ...photoReports.json[0], worker_id: workerId, status: reportStatus }] };
  }, async panel => {
    const alerts = panel.locator('#hiddenPhotoReminders');
    await alerts.getByText(/Потрібне фото прихованих робіт/).waitFor();
    await alerts.getByRole('button', { name: 'Відкрити звіт' }).click();
    assert.equal(await panel.locator('#photoReport').inputValue(), reportId);
    const form = panel.locator('#photoUploadForm');
    const file = form.locator('input[type="file"]');
    const save = form.locator('button');
    await file.setInputFiles({ name: 'test.html', mimeType: 'text/html', buffer: Buffer.from('<html/>') });
    await save.click();
    await panel.getByText('Фото JPG, PNG або WebP до 15 МБ', { exact: true }).waitFor();
    assert.equal(uploads, 0);

    await file.setInputFiles({ name: 'proof.png', mimeType: 'image/png', buffer: picture });
    await form.locator('select[name="stage"]').selectOption('hidden_before_close');
    await form.locator('select[name="subject"]').selectOption('electrical_wiring');
    await save.click();
    await panel.getByText(/Фото завантажено. Спробуйте ще раз зберегти запис/).waitFor();
    await save.click();
    await panel.getByText(/Фото збережено/).waitFor();
    await alerts.waitFor({ state: 'hidden' });
    await panel.locator('#photoGallery').getByText(/Прихована робота перед закриттям.*Електропроводка/).waitFor();
    assert.equal(uploads, 1);
    assert.equal(registrations.length, 2);
    assert.deepEqual(registrations[0], registrations[1]);
    await panel.getByRole('button', { name: 'Питання на фото' }).click();
    await panel.getByText('Приміщення · Кімната 1 | Робота · Монтаж', { exact: true }).waitFor();
    const dimensions = panel.locator('#workPhotoMeasurements');
    await dimensions.getByLabel('Що виміряли').fill('Ширина стіни');
    await dimensions.getByLabel('Значення').fill('2,125');
    await dimensions.getByLabel('Одиниця').selectOption('m');
    await dimensions.getByRole('button', { name: 'Записати розмір' }).click();
    await dimensions.getByText('Ширина стіни · 2.125 м', { exact: true }).waitFor().catch(async error => {
      throw new Error(await dimensions.innerText(), { cause: error });
    });
    await panel.getByRole('button', { name: 'Закрити фото' }).click();
    assert.equal(await dimensions.isVisible(), false);
    const archive = panel.locator('#projectPhotoArchive');
    await archive.locator('summary').click();
    await archive.getByLabel('Початок періоду').fill('2026-11-01');
    await archive.getByLabel('Кінець періоду').fill('2026-11-30');
    await archive.getByRole('button', { name: 'Показати фото' }).click();
    await archive.getByRole('listitem').filter({ hasText: /^2026-11-15T12:00:00Z · Прихована робота перед закриттям Відкрити фото$/u }).waitFor();

    reportStatus = 'owner_approved';
    await panel.locator('#photoProject').dispatchEvent('change');
    await panel.locator('#photoReport').locator(`option[value="${reportId}"]`).filter({ hasText: 'owner_approved' }).waitFor({ state: 'attached' });
    await panel.locator('#photoReport').selectOption(reportId);
    await panel.getByRole('button', { name: 'Питання на фото' }).click();
    await dimensions.getByText('Ширина стіни · 2.125 м', { exact: true }).waitFor();
    assert.equal(await dimensions.locator('form').isVisible(), false);
    assert.equal(measurementWrites, 1);
  }, photoPanel);
});

const attendancePanel = { panelSelector: '#sbuildAttendance' };
const payrollPanel = { panelSelector: '#sbuildWeeklyFinance' };
const closedWeek = '2025-06-09';
const attendanceDay = '2025-06-10';

test('foreman records canonical project attendance and sees weekly person-days', async () => {
  let attendance;
  await openRolePanel('foreman', ({ method, pathname, body, searchParams }) => {
    if (method === 'POST' && pathname === '/rest/v1/rpc/sbuild_work_assignment_roster') {
      assert.equal(body.p_project_id, projectId);
      return { json: [{ user_id: workerId, full_name: 'Тестовий виконавець' }] };
    }
    if (method === 'POST' && pathname === '/rest/v1/rpc/sbuild_record_daily_attendance') {
      assert.deepEqual(body, {
        p_project_id: projectId, p_worker_id: workerId, p_date: attendanceDay,
        p_present: true, p_note: 'Ранкова зміна',
      });
      attendance = { worker_id: workerId, work_date: attendanceDay, present: true, notes: body.p_note };
      return { json: null };
    }
    if (method === 'GET' && pathname === '/rest/v1/sbuild_attendance_daily') {
      assert.equal(searchParams.get('project_id'), 'eq.' + projectId);
      if (searchParams.get('select')?.split(',').includes('day_off')) {
        return { status: 400, json: { code: '42703', message: 'Column day_off does not exist' } };
      }
      if (attendance) assert.deepEqual(searchParams.getAll('work_date'), ['gte.' + closedWeek, 'lt.2025-06-16']);
      return { json: attendance ? [attendance] : [] };
    }
  }, async panel => {
    const form = panel.locator('#sbuildAttendanceForm');
    await form.locator('#attendanceWorker').selectOption(workerId);
    await form.locator('#attendanceDate').fill(attendanceDay);
    await form.locator('#attendanceNotes').fill(' Ранкова зміна ');
    await form.getByRole('button', { name: 'Зберегти день' }).click();
    await panel.getByText('День збережено.', { exact: true }).waitFor();
    const summary = panel.locator('#attendanceSummary');
    await summary.getByRole('cell', { name: 'Ранкова зміна' }).waitFor();
    assert.equal(await summary.getByRole('cell', { name: '1', exact: true }).count(), 1);
  }, attendancePanel);
});

test('worker reads their attendance but cannot edit it', async () => {
  await openRolePanel('worker', ({ method, pathname }) => {
    if (method === 'GET' && pathname === '/rest/v1/sbuild_attendance_daily') {
      return { json: [{ worker_id: workerId, work_date: attendanceDay, present: false, notes: 'Лікарняний' }] };
    }
  }, async panel => {
    await panel.getByRole('cell', { name: 'Лікарняний' }).waitFor();
    assert.equal(await panel.getByRole('button', { name: 'Зберегти день' }).count(), 0);
    assert.equal(await panel.locator('#attendanceProject').inputValue(), projectId);
  }, attendancePanel);
});

test('owner records approved payout without trusting a client amount and sees late balance', async () => {
  let paid = false;
  let saves = 0;
  await openRolePanel('owner', ({ method, pathname, body }) => {
    if (method === 'POST' && pathname === '/rest/v1/rpc/sbuild_weekly_payout_summary') {
      assert.equal(body.p_project_id, projectId);
      if (body.p_week_start !== closedWeek) return { json: [] };
      return { json: [
        { worker_id: workerId, full_name: 'Тестовий виконавець', report_count: paid ? 3 : 2,
          missing_rate_count: 0, earned_amount: paid ? 350 : 300,
          paid_amount: paid ? 300 : null, paid_on: paid ? '2025-06-18' : null },
        { worker_id: 'incomplete-payroll', full_name: 'Тестова неповна відомість', report_count: 1,
          missing_rate_count: 1, earned_amount: 0, paid_amount: null, paid_on: null },
      ] };
    }
    if (method === 'POST' && pathname === '/rest/v1/rpc/sbuild_record_weekly_payout') {
      assert.deepEqual(body, { p_project_id: projectId, p_worker_id: workerId, p_week_start: closedWeek });
      saves += 1;
      paid = true;
      return { json: '00000000-0000-4000-8000-000000000775' };
    }
  }, async panel => {
    await panel.locator('#weeklyFinanceDate').fill(closedWeek);
    await panel.getByText('Є роботи без погодженої розцінки').waitFor();
    const pay = panel.getByRole('button', { name: 'Позначити фактичну виплату' });
    assert.equal(await pay.count(), 1);
    await pay.click();
    await panel.getByText(/Доплата.*50/).waitFor();
    assert.equal(await pay.count(), 0);
    assert.equal(saves, 1);
  }, payrollPanel);
});

test('worker payroll shows own earnings and no management or customer prices', async () => {
  await openRolePanel('worker', ({ method, pathname, body }) => {
    if (method === 'POST' && pathname === '/rest/v1/rpc/sbuild_weekly_payout_summary') {
      assert.equal(body.p_project_id, projectId);
      return { json: [{
        worker_id: workerId, full_name: 'Тестовий користувач', report_count: 1,
        missing_rate_count: 0, earned_amount: 200, paid_amount: null, paid_on: null,
      }] };
    }
  }, async panel => {
    await panel.getByRole('cell', { name: 'Не виплачено' }).waitFor();
    assert.equal(await panel.getByRole('columnheader', { name: /замовнику|дія/i }).count(), 0);
    assert.equal(await panel.getByRole('button', { name: 'Позначити фактичну виплату' }).count(), 0);
  }, payrollPanel);
});

test('owner forms a brigade and approves an exact adjusted allocation', async () => {
  const leadId = '00000000-0000-4000-8000-000000000390';
  const teamId = '00000000-0000-4000-8000-000000000391';
  const roster = [
    { user_id: leadId, full_name: 'Тестовий бригадир', role: 'brigadier' },
    { user_id: workerId, full_name: 'Тестовий член бригади', role: 'worker' },
  ];
  let team;
  let approved = false;
  await openRolePanel('owner', ({ method, pathname, body, searchParams }) => {
    if (method === 'POST' && pathname === '/rest/v1/rpc/sbuild_work_assignment_roster') return { json: roster };
    if (method === 'GET' && pathname === '/rest/v1/sbuild_profiles' && searchParams.get('select') === 'user_id,role') {
      return { json: roster };
    }
    if (method === 'POST' && pathname === '/rest/v1/rpc/sbuild_brigade_pay_context') {
      return { json: team ? [team] : [] };
    }
    if (method === 'POST' && pathname === '/rest/v1/rpc/sbuild_create_brigade_team') {
      assert.deepEqual(body, { p_project_id: projectId, p_lead_id: leadId, p_name: 'Тестова бригада', p_member_ids: [workerId] });
      team = { id: teamId, name: body.p_name, members: roster.map(row => ({ id: row.user_id, name: row.full_name })),
        pool_amount: 300, missing_rate_count: 0, allocations: { [leadId]: 10000, [workerId]: 20000 }, approved: false };
      return { json: teamId };
    }
    if (method === 'POST' && pathname === '/rest/v1/rpc/sbuild_save_brigade_pay_split') {
      assert.equal(body.p_team_id, teamId);
      assert.equal(body.p_approve, true);
      assert.deepEqual(body.p_allocations, { [leadId]: 12500, [workerId]: 17500 });
      approved = true;
      team = { ...team, approved: true, allocations: body.p_allocations };
      return { json: null };
    }
  }, async panel => {
    const create = panel.locator('#brigadeTeamForm');
    await create.getByLabel('Назва бригади').fill('Тестова бригада');
    await create.getByRole('combobox', { name: /Бригадир/ }).selectOption(leadId);
    await create.getByRole('checkbox', { name: 'Тестовий член бригади' }).check();
    await create.getByRole('button', { name: 'Створити бригаду' }).click();
    const allocation = panel.getByRole('form', { name: /Розподіл/ });
    await allocation.getByLabel('Тестовий бригадир').fill('125,00');
    const approve = allocation.getByRole('button', { name: 'Погодити розподіл' });
    await approve.click();
    await panel.getByText('Сума часток має дорівнювати пулу бригади.').waitFor();
    assert.equal(approved, false);
    await allocation.getByLabel('Тестовий член бригади').fill('175,00');
    await approve.click();
    await panel.getByText(/Пул бригади.*Погоджено/).waitFor();
    assert.equal(approved, true);
    assert.equal(await approve.count(), 0);
  }, { panelSelector: '#sbuildBrigadePay' });
});

test('brigadier submits the split without access to owner approval', async () => {
  let proposed = false;
  const team = { id: 'test-team', name: 'Моя бригада', members: [{ id: workerId, name: 'Виконавець' }],
    pool_amount: 300, missing_rate_count: 0, allocations: {}, approved: false };
  await openRolePanel('brigadier', ({ method, pathname, body }) => {
    if (method === 'POST' && pathname === '/rest/v1/rpc/sbuild_brigade_pay_context') return { json: [team] };
    if (method === 'POST' && pathname === '/rest/v1/rpc/sbuild_save_brigade_pay_split') {
      assert.equal(body.p_approve, false);
      assert.deepEqual(body.p_allocations, { [workerId]: 30000 });
      team.allocations = body.p_allocations;
      proposed = true;
      return { json: null };
    }
  }, async panel => {
    await panel.getByLabel('Виконавець').fill('300');
    assert.equal(await panel.getByRole('button', { name: 'Погодити розподіл' }).count(), 0);
    await panel.getByRole('button', { name: 'Подати розподіл' }).click();
    await panel.getByText(/Пул бригади.*На погодженні/).waitFor();
    assert.equal(proposed, true);
  }, { panelSelector: '#sbuildBrigadePay' });
});

test('owner corrects the brigade percentages and a worker sees only their approved share', async () => {
  const ids = [workerId, ...[991, 992, 993].map(n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0'))];
  const members = ids.map((id, i) => ({ id, name: 'Учасник ' + (i + 1) }));
  const keyed = values => Object.fromEntries(ids.map((id, i) => [id, values[i]]));
  const team = {
    id: '00000000-0000-4000-8000-000000000990', name: 'Тестова бригада',
    members, pool_amount: 1000, missing_rate_count: 0, approved: false,
    allocations: keyed([39000, 31000, 15000, 15000]),
    percentage_basis_points: keyed([3900, 3100, 1500, 1500]),
    production_totals: [{ unit: 'м²', quantity: 400 }],
    production_allocations: keyed([156, 124, 60, 60].map(quantity => [{ unit: 'м²', quantity }]))
  };
  await openRolePanel('owner', ({ method, pathname, body }) => {
    if (method === 'POST' && pathname.endsWith('/sbuild_work_assignment_roster')) return { json: [] };
    if (method === 'POST' && pathname.endsWith('/sbuild_brigade_pay_context')) return { json: [team] };
    if (method === 'POST' && pathname.endsWith('/sbuild_save_brigade_percentage')) {
      assert.equal(body.p_team_id, team.id);
      assert.equal(body.p_approve, true);
      assert.deepEqual(body.p_basis_points, keyed([4000, 3000, 1500, 1500]));
      team.percentage_basis_points = body.p_basis_points;
      team.allocations = keyed([40000, 30000, 15000, 15000]);
      team.production_allocations = keyed([160, 120, 60, 60].map(quantity => [{ unit: 'м²', quantity }]));
      team.approved = true;
      return { json: null };
    }
  }, async panel => {
    const distribution = panel.getByRole('form', { name: /Розподіл/ });
    await distribution.locator('input').nth(0).fill('40');
    await distribution.locator('input').nth(1).fill('30');
    await distribution.getByRole('button', { name: 'Погодити розподіл' }).click();
    await panel.getByText(/Пул бригади.*Погоджено/).waitFor();
    assert.deepEqual((await distribution.locator('label p').allTextContents()).map(text => text.split(' · ')[0]),
      ['160 м²', '120 м²', '60 м²', '60 м²']);
  }, { panelSelector: '#sbuildBrigadePay' });

  await openRolePanel('worker', ({ method, pathname }) => {
    if (pathname.endsWith('/sbuild_brigade_pay_context')) assert.fail('Workers must not request payroll context');
    if (method === 'GET' && pathname.endsWith('/sbuild_my_brigade_percentage')) {
      return { json: [{ name: team.name, basis_points: 4000, volumes: team.production_allocations[workerId] }] };
    }
  }, async panel => {
    const result = panel.locator('#brigadePayList');
    await result.getByText('Тестова бригада · 40% · 160 м²', { exact: true }).waitFor();
    assert.doesNotMatch(await result.innerText(), /\b(?:120|60) м²|грн|UAH|₴|Учасник 2/u);
  }, { panelSelector: '#sbuildBrigadePay' });
});

test('assignment report survives project rename and completes two-stage approval', async () => {
  const ownerId = '00000000-0000-4000-8000-000000000303';
  const otherId = '00000000-0000-4000-8000-000000000101';
  const site = { id: projectId, name: 'Об’єкт А', address: 'Адреса А', status: 'active' };
  const other = { id: otherId, name: 'Об’єкт Б', address: 'Адреса Б', status: 'active' };
  let task, submitted;
  const writes = [];
  const denials = [];
  const browser = await launchBrowser();
  const contexts = [];
  const path = '/rest/v1/';
  async function cabinet(role, id) {
    const user = { id, aud: 'authenticated', email: role + '@example.invalid' };
    const flow = await openPage(browser, ({ method, pathname, body, searchParams, authorization }) => {
      if (method === 'POST' && pathname === '/auth/v1/token') {
        return { json: { access_token: role, refresh_token: role, expires_in: 3600, user } };
      }
      if (method === 'GET' && pathname === '/auth/v1/user') return { json: user };
      if (!pathname.startsWith(path)) return;
      const resource = pathname.slice(path.length);
      if (method === 'GET') {
        if (resource === 'sbuild_profiles') return { json: [{ role, full_name: role, active: true }] };
        if (resource === 'sbuild_projects') return { json: [site, other] };
        if (resource === 'sbuild_zones') return { json: searchParams.get('project_id') === 'eq.' + otherId ? [] : zones };
        if (resource === 'sbuild_work_assignments') return { json:
          task && searchParams.get('project_id') === 'eq.' + projectId ? [task] : [] };
        if (resource === 'sbuild_work_reports') return { json: submitted &&
          (!searchParams.has('worker_id') || (role === 'worker' && submitted.status === 'submitted')) ? [submitted] : [] };
        return { json: [] };
      }
      if (resource === 'rpc/sbuild_work_assignment_roster') {
        return { json: [{ user_id: workerId, full_name: 'Виконавець' }] };
      }
      if (resource === 'rpc/sbuild_get_work_approval_route') return { json: 'two_stage' };
      if (method === 'PATCH' && resource === 'sbuild_projects') {
        assert.equal(searchParams.get('id'), 'eq.' + projectId);
        if (role !== 'owner' || authorization !== 'Bearer owner') {
          denials.push('project');
          return { status: 403, json: { code: '42501' } };
        }
        assert.deepEqual(body, { name: 'Оновлений об’єкт А', address: 'Нова адреса А' });
        Object.assign(site, body);
        writes.push('rename');
        return { json: { id: projectId } };
      }
      if (resource === 'sbuild_work_assignment_acknowledgements' && method === 'POST') {
        assert.equal(role, 'worker');
        assert.deepEqual(body, { assignment_id: assignmentId });
        task.acknowledgement = { acknowledged_at: '2026-12-12T09:00:00Z' };
        return { status: 201, json: null };
      }
      if (resource === 'sbuild_work_assignments' && method === 'POST') {
        assert.equal(role, 'foreman');
        assert.equal(body.project_id, projectId);
        assert.equal(body.zone_id, roomZone);
        assert.equal(body.assigned_to, workerId);
        task = { ...body, id: assignmentId, status: 'assigned' };
        writes.push('assignment');
        return { status: 201, json: null };
      }
      if (resource === 'sbuild_work_assignments' && method === 'PATCH') {
        assert.equal(role, 'worker');
        assert.equal(searchParams.get('id'), 'eq.' + assignmentId);
        assert.equal(searchParams.get('project_id'), 'eq.' + projectId);
        assert.equal(searchParams.get('status'), 'eq.' + task.status);
        if (body.status === 'submitted') assert.equal(body.report_id, reportId);
        Object.assign(task, body);
        writes.push(body.status === 'submitted' ? 'link' : 'start');
        return { json: [{ id: assignmentId }] };
      }
      if (resource === 'sbuild_work_reports' && method === 'POST') {
        assert.equal(role, 'worker');
        assert.equal(body.length, 1);
        assert.equal(body[0].project_id, projectId);
        assert.equal(body[0].zone_id, roomZone);
        assert.equal(body[0].worker_id, workerId);
        assert.equal(body[0].quantity, 7.5);
        assert.equal(body[0].description, title);
        submitted = { ...body[0], id: reportId, approval_route: 'two_stage' };
        writes.push('report');
        return { status: 201, json: null };
      }
      if (resource === 'sbuild_work_reports' && method === 'PATCH') {
        assert.equal(searchParams.get('id'), 'eq.' + reportId);
        if (submitted.status === 'owner_approved') {
          denials.push('report');
          return { status: 403, json: { code: '42501' } };
        }
        assert.equal(searchParams.get('status'), 'eq.' + submitted.status);
        if (submitted.status === 'submitted') {
          assert.equal(role, 'foreman');
          assert.deepEqual(body, { status: 'foreman_approved', foreman_approved_by: managerId });
        } else {
          assert.equal(role, 'owner');
          assert.deepEqual(body, { status: 'owner_approved', owner_approved_by: ownerId });
        }
        Object.assign(submitted, body);
        writes.push(body.status);
        assert.equal(searchParams.get('select'),'id,status');
        return { json:[{id:submitted.id,status:submitted.status}] };
      }
      if (resource.startsWith('rpc/')) return { json: [] };
    });
    contexts.push(flow);
    const { page } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill(user.email);
    await page.locator('#password').fill('synthetic-password');
    await page.locator('#login button').first().click();
    await page.locator('#identity').filter({ hasText: role }).waitFor({ state: 'attached' });
    return page;
  }
  const visit = (page, tab) => page.locator('nav [data-tab="' + tab + '"]').click();
  const assignments = page => page.locator('#sbuildAssignments');
  const fold = (page, text) => page.getByText(text, { exact: true }).click();
  const reportList = page => page.locator('#reportList');
  const mockWrite = (page, resource, id, token, changes) => page.evaluate(async ({ resource, id, token, changes }) => {
    const host = 'https://nwwrxisppqarulclufaf.supabase.co';
    const response = await fetch(host + '/rest/v1/' + resource + '?id=eq.' + id, {
      method: 'PATCH',
      headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(changes),
    });
    return response.status;
  }, { resource, id, token, changes });

  try {
    const foreman = await cabinet('foreman', managerId);
    await visit(foreman, 'reports');
    await assignments(foreman).locator('summary').first().click();
    const assign = assignments(foreman).locator('form');
    await assign.getByLabel('Назва роботи').fill(title);
    await assign.getByLabel('Технологія виконання роботи').fill(instruction);
    await assign.getByLabel('Зона').selectOption(roomZone);
    await assign.getByLabel('Виконавець').selectOption(workerId);
    await assign.getByRole('button', { name: 'Призначити роботу' }).click();
    await assignments(foreman).getByText('Завдання створено.').waitFor();

    const worker = await cabinet('worker', workerId);
    await visit(worker, 'reports');
    await assignments(worker).locator('summary').first().click();
    await assignments(worker).getByText('Технологія виконання', { exact: true }).click();
    await assignments(worker).getByRole('button', { name: 'Підтвердити ознайомлення' }).click();
    await assignments(worker).getByRole('button', { name: 'Почати роботу' }).click();
    await assignments(worker).getByRole('button', { name: 'Створити звіт' }).click();
    const form = worker.locator('#reportForm');
    await form.locator('[name=description]').filter({ visible: true }).waitFor();
    await worker.waitForFunction(expected => document.querySelector('#reportZone').value === expected, roomZone);
    await form.locator('[name=quantity]').fill('7.5');
    await form.locator('#reportDraftSave').click();
    await form.getByRole('status').getByText(/збережено/).waitFor();
    assert.equal(submitted, undefined, 'Draft does not yet have a server report ID');
    const taskBefore = { ...task };

    const owner = await cabinet('owner', ownerId);
    await visit(owner, 'projects');
    const card = owner.locator('#projectList article').first();
    await card.getByRole('button', { name: 'Редагувати об’єкт' }).click();
    await card.getByLabel('Назва об’єкта').fill('Оновлений об’єкт А');
    await card.getByLabel('Адреса об’єкта').fill('Нова адреса А');
    await card.getByRole('button', { name: 'Зберегти зміни' }).click();
    await card.getByText('Оновлений об’єкт А').waitFor();
    await owner.reload();
    await visit(owner, 'projects');
    await card.getByText('Нова адреса А').waitFor();
    assert.equal(await owner.locator('#projectList article').count(), 2);
    assert.deepEqual(task, taskBefore);
    assert.equal(site.id, projectId);
    assert.deepEqual(other, { id: otherId, name: 'Об’єкт Б', address: 'Адреса Б', status: 'active' });

    await worker.reload();
    await visit(worker, 'projects');
    await worker.locator('#projectList article').first().getByText('Оновлений об’єкт А').waitFor();
    assert.equal(await worker.getByRole('button', { name: 'Редагувати об’єкт' }).count(), 0);
    assert.equal(await mockWrite(worker, 'sbuild_projects', projectId, 'worker', { name: 'Заборонена зміна' }), 403);
    await visit(worker, 'reports');
    await fold(worker, '＋ Новий звіт');
    await form.locator('#reportProject').selectOption(otherId);
    assert.equal(await form.locator('#reportDraftRestore').isVisible(), false);
    await form.locator('#reportProject').selectOption(projectId);
    await form.locator('#reportDraftRestore').click();
    await form.getByRole('status').getByText(/відновлено/).waitFor();
    await worker.waitForFunction(expected => document.querySelector('#reportZone').value === expected, roomZone);
    assert.equal(await form.locator('#reportZone').inputValue(), roomZone);
    assert.equal(await form.locator('[name=quantity]').inputValue(), '7.5');
    await form.getByRole('button', { name: 'Надіслати звіт на погодження' }).click();
    await worker.waitForFunction(() => document.querySelector('#reportList').textContent.includes('Подано на погодження'));

    await assignments(worker).locator('summary').first().click();
    await assignments(worker).getByRole('button', { name: 'Додати звіт до завдання' }).click();
    await assignments(worker).getByText(/Звіт подано/).waitFor();
    assert.deepEqual([task.id, task.project_id, task.zone_id, task.report_id], [assignmentId, projectId, roomZone, reportId]);

    await foreman.reload();
    await visit(foreman, 'reports');
    await fold(foreman, 'Звіти та погодження');
    await reportList(foreman).getByRole('button', { name: 'Погодити виконробом' }).click();
    await reportList(foreman).getByText(/Погоджено виконробом/).waitFor();

    await owner.reload();
    await visit(owner, 'reports');
    await fold(owner, 'Звіти та погодження');
    owner.once('dialog', dialog => dialog.accept());
    await reportList(owner).getByRole('button', { name: 'Затвердити директором' }).click();
    await reportList(owner).getByText(/Затверджено директором/).waitFor();
    await owner.reload();
    await visit(owner, 'reports');
    await fold(owner, 'Звіти та погодження');
    await reportList(owner).getByText(/7\.5 м².*Затверджено директором/).waitFor();
    assert.equal(await reportList(owner).getByRole('button', { name: 'Редагувати' }).count(), 0);
    assert.equal(await mockWrite(owner, 'sbuild_work_reports', reportId, 'owner', { quantity: 8 }), 403);
    assert.equal(submitted.quantity, 7.5);
    assert.deepEqual(denials, ['project', 'report']);
    assert.deepEqual(writes, ['assignment', 'start', 'rename', 'report', 'link', 'foreman_approved', 'owner_approved']);
    for (const flow of contexts) flow.assertClean();
  } finally {
    for (const flow of contexts) await flow.context.close();
    await browser.close();
  }
});

test('final approval changes only the assignment linked to the approved report', async () => {
  let reportStatus = 'submitted';
  const otherTitle = 'Монтаж плінтуса в тій самій кімнаті';
  const other = { ...assignment, id: '00000000-0000-4000-8000-000000000402', title: otherTitle,
    status: 'in_progress' };
  await openRolePanel('worker', ({ method, pathname, searchParams }) => {
    if (method !== 'GET' || pathname !== assignmentPath) return;
    assert.match(searchParams.get('select'), /report:sbuild_work_reports!sbuild_work_assignments_report_id_fkey\(status\)/);
    return { json: [
      { ...assignment, status: 'submitted', report_id: reportId, report: { status: reportStatus } },
      other,
    ] };
  }, async panel => {
    const completed = panel.locator('article').filter({ hasText: title });
    const unaffected = panel.locator('article').filter({ hasText: otherTitle });
    await completed.getByText(/Кімната 5 · Звіт подано/).waitFor();
    await unaffected.getByText(/Кімната 5 · У роботі/).waitFor();
    assert.equal(await completed.getByText(/Затверджено директором/).count(), 0);
    reportStatus = 'owner_approved';
    await panel.getByRole('button', { name: 'Оновити завдання' }).click();
    await completed.getByText(/Кімната 5 · Затверджено директором/).waitFor();
    await unaffected.getByText(/Кімната 5 · У роботі/).waitFor();
    assert.equal(await completed.getByRole('button', { name: 'Повернути в роботу' }).count(), 0);
    assert.equal(await unaffected.getByRole('button', { name: 'Створити звіт' }).count(), 1);
  });
});

test('foreman sets and edits a same-zone predecessor without offering cancelled or cyclic choices', async () => {
  const prior = { ...assignment, id: '00000000-0000-4000-8000-000000000410', title: 'Підготовка основи', predecessor_assignment_id: null };
  const alternative = { ...prior, id: '00000000-0000-4000-8000-000000000411', title: 'Вирівнювання основи' };
  const foreignZone = { ...prior, id: '00000000-0000-4000-8000-000000000412', title: 'Інша зона', zone_id: buildingZone };
  const cancelled = { ...prior, id: '00000000-0000-4000-8000-000000000413', title: 'Скасована робота', status: 'cancelled' };
  const later = { ...prior, id: '00000000-0000-4000-8000-000000000414', title: 'Наступний шар', predecessor_assignment_id: assignmentId };
  let posted;
  let changed;
  let created;
  await openRolePanel('foreman', ({ method, pathname, body, searchParams }) => {
    if (method === 'POST' && pathname === '/rest/v1/rpc/sbuild_work_assignment_roster') {
      return { json: [{ user_id: workerId, full_name: 'Тестовий виконавець' }] };
    }
    if (pathname !== assignmentPath) return;
    if (method === 'GET') {
      assert.match(searchParams.get('select'), /predecessor_assignment_id/);
      assert.match(searchParams.get('select'), /,priority/);
      return { json: [prior, alternative, foreignZone, cancelled, ...(created ? [created, later] : [])] };
    }
    if (method === 'POST') {
      posted = body;
      created = { ...assignment, ...body };
      return { status: 201, json: null };
    }
    if (method === 'PATCH') {
      assert.equal(searchParams.get('project_id'), 'eq.' + projectId);
      assert.equal(searchParams.get('status'), 'eq.assigned');
      assert.equal(searchParams.get('id'), 'eq.' + assignmentId);
      assert.equal(searchParams.get('predecessor_assignment_id'), 'eq.' + prior.id);
      changed = body;
      created = { ...created, ...body };
      return { json: [{ id: assignmentId }] };
    }
  }, async (panel, page) => {
    const form = panel.locator('#assignmentForm');
    await form.getByLabel('Назва роботи').fill(title);
    await form.getByLabel('Технологія виконання роботи').fill(instruction);
    await form.getByLabel('Зона').selectOption(roomZone);
    await form.getByLabel('Виконавець').selectOption(workerId);
    const initialChoice = form.getByLabel('Попереднє завдання');
    assert.deepEqual(await initialChoice.locator('option').allTextContents(),
      ['Без попереднього завдання', prior.title, alternative.title]);
    await initialChoice.selectOption(prior.id);
    await form.getByLabel('Терміновість').selectOption('urgent');
    await form.getByRole('button', { name: 'Призначити роботу' }).click();
    const createdCard = panel.locator('article').filter({ has: page.locator('strong').filter({ hasText: /^Шпаклювання стіни$/ }) });
    await createdCard.getByText('Попереднє завдання: ' + prior.title + ' · Очікує остаточного погодження').waitFor();
    assert.equal(posted.predecessor_assignment_id, prior.id);
    assert.equal(posted.priority, 'urgent');
    await createdCard.getByText(/^Термінове ·/).waitFor();
    const editedChoice = createdCard.getByLabel('Попереднє завдання');
    assert.deepEqual(await editedChoice.locator('option').allTextContents(),
      ['Без попереднього завдання', prior.title, alternative.title]);
    await editedChoice.selectOption(alternative.id);
    await createdCard.getByRole('button', { name: 'Зберегти попереднє завдання' }).click();
    await createdCard.getByText('Попереднє завдання: ' + alternative.title + ' · Очікує остаточного погодження').waitFor();
    assert.deepEqual(changed, { predecessor_assignment_id: alternative.id });
  });
});

test('worker can only start after a visible predecessor is finally approved', async () => {
  const previous = { ...assignment, id: '00000000-0000-4000-8000-000000000420', title: 'Підготовчий шар',
    status: 'submitted', report_id: reportId, report: { status: 'foreman_approved' } };
  let next = { ...assignment, predecessor_assignment_id: previous.id };
  const updates = [];
  await openRolePanel('worker', ({ method, pathname, body, searchParams }) => {
    if (pathname !== assignmentPath) return;
    if (method === 'GET') return { json: [previous, next] };
    if (method === 'PATCH') {
      assert.equal(searchParams.get('project_id'), 'eq.' + projectId);
      assert.equal(searchParams.get('id'), 'eq.' + assignmentId);
      updates.push(body);
      next = { ...next, ...body };
      return { json: [{ id: assignmentId }] };
    }
  }, async panel => {
    const card = panel.locator('article').filter({ hasText: title });
    const start = card.getByRole('button', { name: 'Почати роботу' });
    await card.getByText('Попереднє завдання: ' + previous.title + ' · Очікує остаточного погодження').waitFor();
    assert.equal(await start.isDisabled(), true);
    assert.deepEqual(updates, []);
    previous.report.status = 'owner_approved';
    await panel.getByRole('button', { name: 'Оновити завдання' }).click();
    await card.getByText('Попереднє завдання: ' + previous.title + ' · Остаточно погоджено').waitFor();
    assert.equal(await start.isEnabled(), true);
    await start.click();
    await card.getByText(/Кімната 5 · У роботі/).waitFor();
    assert.deepEqual(updates, [{ status: 'in_progress', report_id: null }]);
  });
});

test('ordered inspection unlocks only the next step and retains an incomplete draft', async () => {
  const qualityPath = '/rest/v1/sbuild_quality_checklists';
  let checklist;
  const updates = [];
  await openRolePanel('worker', ({ method, pathname, body, searchParams }) => {
    if (pathname !== qualityPath) return;
    if (method === 'GET') return { json: checklist ? [checklist] : [] };
    if (method === 'POST') {
      assert.equal(body.ordered_steps, true);
      assert.equal(body.status, 'draft');
      assert.ok(body.items.length > 2 && body.items.every(item => !item.done));
      checklist = { ...body, id: 'ordered-inspection' };
      return { status: 201, json: null };
    }
    if (method === 'PATCH') {
      assert.equal(searchParams.get('project_id'), 'eq.' + projectId);
      assert.equal(searchParams.get('id'), 'eq.ordered-inspection');
      assert.equal(searchParams.get('select'), 'id,status');
      updates.push(body);
      checklist = { ...checklist, ...body };
      return { json: { id: checklist.id, status: checklist.status } };
    }
  }, async (panel, page) => {
    const form = panel.locator('#controlQualityForm');
    await form.getByLabel('Спеціальність').selectOption('facade');
    await form.getByLabel('Назва перевірки').fill('Упорядкована перевірка');
    await form.getByLabel('Перевіряти кроки послідовно').check();
    await form.getByRole('button', { name: 'Створити чекліст' }).click();
    const result = panel.locator('#controlQuality');
    await result.getByText('Упорядкована перевірка · Чернетка', { exact: true }).waitFor();
    const checks = result.getByRole('checkbox');
    const submit = result.getByRole('button', { name: 'Подати чекліст' });
    assert.ok(await checks.nth(1).isDisabled());
    assert.ok(await submit.isDisabled());
    await checks.first().check();
    assert.ok(await checks.nth(1).isEnabled());
    assert.ok(await checks.nth(2).isDisabled());
    await Promise.all([
      page.waitForResponse(response => new URL(response.url()).pathname === qualityPath &&
        response.request().method() === 'PATCH'),
      result.getByRole('button', { name: 'Зберегти чернетку' }).click()
    ]);
    assert.ok(await checks.first().isChecked());
    assert.equal(updates[0].status, 'draft');
    assert.equal(updates[0].items.filter(item => item.done).length, 1);
    await checks.nth(1).check();
    await checks.first().uncheck();
    assert.ok(!(await checks.nth(1).isChecked()));
    assert.ok(await checks.nth(1).isDisabled());
    for (let index = 0; index < checklist.items.length; index++) await checks.nth(index).check();
    assert.ok(await submit.isEnabled());
    await submit.click();
    await result.getByText('Упорядкована перевірка · Подано', { exact: true }).waitFor();
    assert.equal(updates[1].status, 'submitted');
    assert.ok(updates[1].items.every(item => item.done));
  }, { panelSelector: '#sbuildControlAnalytics' });
});

test('thickness inspection records both failed and accepted readings against project tolerance', async () => {
  const qualityPath = '/rest/v1/sbuild_quality_checklists';
  let checklist = { id: 'thickness-inspection', project_id: projectId, status: 'draft',
    title: 'Товщина штукатурки', created_by: managerId, items: [{ text: 'Виміряти товщину шару', done: false }] };
  let rule;
  let latest;
  const readings = [];
  await openRolePanel('foreman', ({ method, pathname, body, searchParams }) => {
    if (pathname === qualityPath) {
      if (method === 'GET') return { json: [checklist] };
      if (method === 'PATCH') {
        if (!latest || latest.measured_mm < 8 || latest.measured_mm > 10) {
          return { status: 400, json: { message: 'Замір поза проєктним допуском' } };
        }
        assert.equal(searchParams.get('select'), 'id,status');
        checklist = { ...checklist, ...body };
        return { json: { id: checklist.id, status: checklist.status } };
      }
    }
    if (pathname.endsWith('/sbuild_quality_thickness_rules')) {
      assert.equal(searchParams.get('checklist_id'), 'eq.' + checklist.id);
      return { json: rule ? [rule] : [] };
    }
    if (pathname.endsWith('/sbuild_quality_thickness_readings')) return { json: latest ? [latest] : [] };
    if (pathname.endsWith('/rpc/sbuild_configure_checklist_thickness')) {
      assert.deepEqual(body, { p_checklist_id: checklist.id, p_step_number: 1,
        p_min_mm: 8, p_max_mm: 10, p_project_reference: 'Синтетичний проєкт · розріз 2' });
      rule = { min_mm: body.p_min_mm, max_mm: body.p_max_mm, project_reference: body.p_project_reference };
      return { json: true };
    }
    if (pathname.endsWith('/rpc/sbuild_record_checklist_thickness')) {
      assert.equal(body.p_checklist_id, checklist.id);
      assert.equal(body.p_step_number, 1);
      latest = { measured_mm: body.p_measured_mm };
      readings.push(body.p_measured_mm);
      return { json: body.p_measured_mm >= 8 && body.p_measured_mm <= 10 };
    }
  }, async panel => {
    const result = panel.locator('#controlQuality');
    await result.getByText('Заміри товщини шару', { exact: true }).click();
    await result.getByLabel('Мінімальна товщина, мм').fill('8');
    await result.getByLabel('Максимальна товщина, мм').fill('10');
    await result.getByLabel('Проєктна вимога').fill('Синтетичний проєкт · розріз 2');
    await result.getByRole('button', { name: 'Задати допуск' }).click();
    await result.getByText('Допуск: 8–10 мм · Синтетичний проєкт · розріз 2').waitFor();
    await result.getByLabel('Виміряна товщина, мм').fill('7.5');
    await result.getByRole('button', { name: 'Записати замір' }).click();
    await result.getByText('Останній замір: 7.5 мм · поза допуском').waitFor();
    await result.getByRole('checkbox').check();
    await result.getByRole('button', { name: 'Зберегти', exact: true }).click();
    await panel.getByText('Замір поза проєктним допуском', { exact: true }).waitFor();
    assert.equal(checklist.status, 'draft');
    await result.getByLabel('Виміряна товщина, мм').fill('8');
    await result.getByRole('button', { name: 'Записати замір' }).click();
    await result.getByText('Останній замір: 8 мм · у межах допуску').waitFor();
    await result.getByRole('button', { name: 'Зберегти', exact: true }).click();
    await result.getByText('Товщина штукатурки · Подано', { exact: true }).waitFor();
    assert.deepEqual(readings, [7.5, 8]);
  }, { panelSelector: '#sbuildControlAnalytics' });
});

test('records ambient readings and displays the server start and deadline of a specified drying pause', async () => {
  const checklist = { id: 'ambient-and-pause', project_id: projectId, status: 'draft',
    title: 'Контроль покриття', created_by: managerId, items: [{ text: 'Перевірити умови', done: false }] };
  let reading;
  let start;
  await openRolePanel('foreman', ({ method, pathname, searchParams, body }) => {
    const operation = pathname.split('/').at(-1);
    if (operation === 'sbuild_quality_checklists' && method === 'GET') return { json: [checklist] };
    if (operation === 'sbuild_quality_ambient_rules') {
      assert.equal(searchParams.get('checklist_id'), 'eq.' + checklist.id);
      return { json: [{ min_c: 12, max_c: 24, min_rh: 25, max_rh: 65, project_reference: 'Специфікація А' }] };
    }
    if (operation === 'sbuild_quality_ambient_readings') return { json: reading ? [reading] : [] };
    if (operation === 'sbuild_record_checklist_ambient') {
      assert.equal(body.p_checklist_id, checklist.id);
      assert.equal(body.p_step_number, 1);
      reading = { measured_c: body.p_measured_c, measured_rh: body.p_measured_rh };
      return { json: reading.measured_c === 20 && reading.measured_rh === 60 };
    }
    if (operation === 'sbuild_quality_pause_rules') {
      return { json: [{ duration_seconds: 600, pause_kind: 'drying', project_reference: 'Специфікація Б' }] };
    }
    if (operation === 'sbuild_quality_pause_starts') return { json: start ? [start] : [] };
    if (operation === 'sbuild_start_checklist_pause') {
      assert.deepEqual(body, { p_checklist_id: checklist.id, p_step_number: 1 });
      start = { started_at: '2026-12-03T10:00:00Z' };
      return { json: start.started_at };
    }
  }, async panel => {
    const result = panel.locator('#controlQuality');
    await result.getByText('Температура й вологість', { exact: true }).click();
    await result.getByLabel('Виміряна температура, °C').fill('20');
    await result.getByLabel('Виміряна відносна вологість, %').fill('66');
    await result.getByRole('button', { name: 'Записати умови' }).click();
    await result.getByText('Останній замір: 20 °C · 66% · поза допуском').waitFor();
    await result.getByLabel('Виміряна температура, °C').fill('20');
    await result.getByLabel('Виміряна відносна вологість, %').fill('60');
    await result.getByRole('button', { name: 'Записати умови' }).click();
    await result.getByText('Останній замір: 20 °C · 60% · у межах допуску').waitFor();
    await result.getByText('Висихання й технологічні паузи', { exact: true }).click();
    await result.getByText('Висихання · 600 с · Специфікація Б').waitFor();
    await result.getByRole('button', { name: 'Зафіксувати початок' }).click();
    await result.getByText(/Початок: .*12:00:00/).waitFor();
    await result.getByText(/Найраніше завершення: .*12:10:00/).waitFor();
    await panel.locator('#controlReload').click();
    await result.getByText(/Найраніше завершення: .*12:10:00/).waitFor({ state: 'detached' });
    await result.getByText('Висихання й технологічні паузи', { exact: true }).click();
    await result.getByText(/Найраніше завершення: .*12:10:00/).waitFor();
    assert.equal(await result.getByRole('button', { name: 'Зафіксувати початок' }).count(), 0);

  }, { panelSelector: '#sbuildControlAnalytics' });
});

test('late assignment save preserves a new title and instruction typed by the foreman', async () => {
  let entered, release;
  const pending = new Promise(resolve => { entered = resolve; });
  const reply = new Promise(resolve => { release = resolve; });
  const writes = [];
  let tasks = [];
  try {
    await openRolePanel('foreman', ({ method, pathname, body }) => {
      if (method === 'POST' && pathname.endsWith('/sbuild_work_assignment_roster')) {
        return { json: [{ user_id: workerId, full_name: 'Тестовий виконавець' }] };
      }
      if (pathname !== assignmentPath) return;
      if (method === 'GET') return { json: tasks };
      if (method === 'POST') {
        writes.push(body);
        entered();
        return reply.then(() => {
          tasks = [{ ...assignment, ...body }];
          return { status: 201, json: null };
        });
      }
    }, async panel => {
      const form = panel.locator('#assignmentForm');
      const titleInput = form.getByLabel('Назва роботи');
      const instructions = form.getByLabel('Технологія виконання роботи');
      const submit = form.locator('[type=submit]');
      await titleInput.fill(title);
      await instructions.fill(instruction);
      await form.getByLabel('Зона').selectOption(roomZone);
      await form.getByLabel('Виконавець').selectOption(workerId);
      await submit.click();
      await pending;
      await titleInput.fill('Друге завдання');
      await instructions.fill('Інструкція до наступного завдання');
      assert.equal(await submit.isDisabled(), true);
      release();
      await panel.locator('#assignmentList').getByText(title, { exact: false }).first().waitFor();
      assert.equal(await titleInput.inputValue(), 'Друге завдання');
      assert.equal(await instructions.inputValue(), 'Інструкція до наступного завдання');
      assert.equal(writes.length, 1);
      assert.equal(writes[0].title, title);
      assert.equal(writes[0].instruction_text, instruction);
    });
  } finally {
    release();
  }
});

test('weekly payout waits for authoritative state after a missing recording acknowledgement', async () => {
  const writes = [];
  let published = false;
  await openRolePanel('owner', ({ method, pathname, body }) => {
    if (method === 'POST' && pathname.endsWith('/sbuild_weekly_payout_summary')) {
      if (body.p_week_start !== closedWeek) return { json: [] };
      return { json: [{
        worker_id: workerId, full_name: 'Тестовий виконавець', report_count: 2, missing_rate_count: 0,
        earned_amount: 300, paid_amount: published ? 300 : null, paid_on: published ? '2025-06-18' : null,
      }] };
    }
    if (method === 'POST' && pathname.endsWith('/sbuild_record_weekly_payout')) {
      writes.push(body);
      return { json: null };
    }
  }, async panel => {
    await panel.locator('#weeklyFinanceDate').fill(closedWeek);
    const pay = panel.getByRole('button', { name: 'Позначити фактичну виплату' });
    await pay.click();
    await panel.getByText('Результат запису не підтверджено. Оновіть відомість перед повтором.', { exact: true })
      .waitFor({ timeout: 1500 });
    assert.equal(await panel.getByText('Виплату зафіксовано.', { exact: true }).count(), 0);
    assert.equal(await pay.isDisabled(), true);
    published = true;
    await panel.locator('#weeklyFinanceRefresh').click();
    await panel.getByText('Виплачено 2025-06-18', { exact: true }).waitFor();
    assert.equal(await pay.count(), 0);
    assert.deepEqual(writes, [{ p_project_id: projectId, p_worker_id: workerId, p_week_start: closedWeek }]);
  }, payrollPanel);
});

test('worker must choose the intended report when multiple submitted reports share the assignment zone', async () => {
  const nextId = '00000000-0000-4000-8000-000000000502';
  let task = {...assignment,status:'in_progress'};
  const writes = [];
  await openRolePanel('worker',({method,pathname,body,searchParams})=>{
    if (method==='GET' && pathname==='/rest/v1/sbuild_work_reports' && searchParams.has('worker_id')) {
      return {json:[report,{...report,id:nextId,description:'Пізніший звіт для цього завдання'}]};
    }
    if (pathname!==assignmentPath) return;
    if (method==='GET') return {json:[task]};
    if (method==='PATCH') {
      writes.push(body);
      task={...task,...body};
      return {json:[{id:assignmentId}]};
    }
  },async panel=>{
    const attach=panel.getByRole('button',{name:'Додати звіт до завдання'});
    await attach.waitFor();
    assert.equal(await attach.isDisabled(),true);
    assert.deepEqual(writes,[]);
    const choice=panel.getByLabel('Поданий звіт');
    assert.equal(await choice.inputValue(),'');
    await choice.selectOption(nextId);
    await attach.click();
    await panel.getByText(/Звіт подано/).waitFor();
    assert.deepEqual(writes,[{status:'submitted',report_id:nextId}]);
  });
});

test('an unavailable linked report cannot silently turn a checklist draft into a general one',async()=>{
  const qualityPath='/rest/v1/sbuild_quality_checklists';
  let finalized=false;
  const written=[];
  await openRolePanel('worker',({method,pathname,searchParams,body})=>{
    if(method==='GET'&&pathname==='/rest/v1/sbuild_work_reports'&&
       searchParams.get('select')==='id,description,zone_id,status,work_date,worker_id'){
      return {json:[{...report,worker_id:workerId,status:finalized?'owner_approved':'submitted'}]};
    }
    if(pathname===qualityPath&&method==='GET')return {json:written};
    if(pathname===qualityPath&&method==='POST'){
      written.push({...body,id:'synthetic-general'});
      return {status:201,json:null};
    }
  },async panel=>{
    const form=panel.locator('#controlQualityForm'), selected=form.locator('#qualityReport');
    const create=form.getByRole('button',{name:'Створити чекліст'});
    await selected.selectOption(reportId);
    await form.getByLabel('Назва перевірки').fill('Чернетка пов’язаного огляду');
    finalized=true;
    await panel.locator('#controlReload').click();
    await selected.locator('option[value="'+reportId+'"]:not(:disabled)').waitFor({state:'detached'});
    assert.equal(await selected.inputValue(),reportId);
    assert.equal(await create.isDisabled(),true);
    assert.equal(await form.getByLabel('Назва перевірки').inputValue(),'Чернетка пов’язаного огляду');
    assert.deepEqual(written,[]);
    await selected.selectOption('');
    await create.click();
    await panel.locator('#controlQuality').getByText(/Чернетка пов’язаного огляду/).waitFor();
    assert.equal(written.length,1);
    assert.equal(written[0].report_id,null);
  },{panelSelector:'#sbuildControlAnalytics'});
});

test('assignment refresh preserves an urgent draft only in the same project context',async()=>{
  const otherId='00000000-0000-4000-8000-000000000610';
  const updates=[];
  await openRolePanel('foreman',({method,pathname,body})=>{
    if(method==='GET'&&pathname==='/rest/v1/sbuild_projects')return {json:[
      {id:projectId,name:'Перший об’єкт'},{id:otherId,name:'Другий об’єкт'},
    ]};
    if(method==='GET'&&pathname===assignmentPath)return {json:[]};
    if(method==='POST'&&pathname===assignmentPath){updates.push(body);return {status:201};}
    if(method==='POST'&&pathname==='/rest/v1/rpc/sbuild_work_assignment_roster')
      return {json:[{user_id:workerId,full_name:'QA'}]};
  },async(panel,page)=>{
    const form=panel.locator('form');
    const priority=form.getByLabel('Терміновість');
    await priority.selectOption('urgent');
    await form.getByLabel('Назва роботи').fill('Незбережена термінова робота');
    const read=page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===assignmentPath);
    await panel.getByRole('button',{name:'Оновити завдання'}).click();
    await read;
    await priority.waitFor({state:'visible'});
    assert.equal(await priority.inputValue(),'urgent');
    assert.equal(await form.getByLabel('Назва роботи').inputValue(),'Незбережена термінова робота');
    await panel.locator('#assignmentProject').selectOption(otherId);
    await priority.waitFor({state:'visible'});
    assert.equal(await priority.inputValue(),'normal');
    assert.deepEqual(updates,[]);
  });
});

test('an old assignment start error cannot overwrite the freshly reopened project list', async () => {
  const projectB = '00000000-0000-4000-8000-000000000110';
  let release, started;
  const pending = new Promise(resolve => { release = resolve; });
  const requested = new Promise(resolve => { started = resolve; });
  let writes = 0;
  await openRolePanel('worker', ({ method, pathname, body, searchParams }) => {
    if (method === 'GET' && pathname === '/rest/v1/sbuild_projects') {
      return {json:[{id:projectId,name:'Синтетичний А'},{id:projectB,name:'Синтетичний Б'}]};
    }
    if (pathname !== assignmentPath) return;
    if (method === 'GET') return {json:searchParams.get('project_id') === 'eq.' + projectId ? [assignment] : []};
    if (method === 'PATCH') {
      ++writes;
      assert.equal(searchParams.get('project_id'),'eq.' + projectId);
      assert.equal(searchParams.get('id'),'eq.' + assignmentId);
      assert.deepEqual(body,{status:'in_progress',report_id:null});
      started();
      return pending.then(() => ({status:409,json:{code:'40001',message:'Попередній запуск не підтверджено'}}));
    }
  }, async (panel, page) => {
    const start = panel.getByRole('button',{name:'Почати роботу',exact:true});
    const previousStart = await start.elementHandle();
    assert.ok(previousStart);
    await start.click();
    try {
      await requested;
      await panel.locator('#assignmentProject').selectOption(projectB);
      await page.waitForFunction(node => !node.isConnected, previousStart);
      await panel.locator('#assignmentProject').selectOption(projectId);
      await start.waitFor();
      assert.equal(await panel.locator('#assignmentStatus').textContent(),'');
    } finally {
      release();
    }
    await page.waitForFunction(node => !node.disabled, previousStart);
    assert.equal(await panel.locator('#assignmentStatus').textContent(),'');
    assert.equal(await start.isEnabled(),true);
    assert.equal(writes,1);
  });
});

test('two confirmed starts in one assignment view both refresh the same project', async () => {
  const otherId = '00000000-0000-4000-8000-000000000402';
  const tasks = new Map([
    [assignmentId,{...assignment}],
    [otherId,{...assignment,id:otherId,title:'Друге синтетичне завдання'}],
  ]);
  const blocked = new Map();
  const writes = [];
  await openRolePanel('worker', ({ method, pathname, body, searchParams }) => {
    if (pathname !== assignmentPath) return;
    if (method === 'GET') return {json:[...tasks.values()]};
    if (method === 'PATCH') {
      const id = searchParams.get('id').slice(3);
      assert.equal(searchParams.get('project_id'),'eq.' + projectId);
      assert.equal(searchParams.get('status'),'eq.assigned');
      assert.deepEqual(body,{status:'in_progress',report_id:null});
      writes.push(id);
      return new Promise(resolve => blocked.set(id,() => {
        tasks.set(id,{...tasks.get(id),...body});
        resolve({json:[{id}]});
      }));
    }
  }, async (panel, page) => {
    const rows = panel.locator('#assignmentList article');
    const first = rows.filter({hasText:title});
    const second = rows.filter({hasText:'Друге синтетичне завдання'});
    const startSecond = second.getByRole('button',{name:'Почати роботу',exact:true});
    const oldSecond = await startSecond.elementHandle();
    assert.ok(oldSecond);
    await first.getByRole('button',{name:'Почати роботу',exact:true}).click();
    await startSecond.click();
    const until = new Promise((resolve, reject) => {
      const timer = setTimeout(() => { clearInterval(poll); reject(new Error('Expected two PATCH requests')); }, 3000);
      const poll = setInterval(() => {
        if (blocked.has(assignmentId) && blocked.has(otherId)) {
          clearInterval(poll); clearTimeout(timer); resolve();
        }
      }, 10);
    });
    try {
      await until;
      blocked.get(assignmentId)();
      await first.getByRole('button',{name:'Створити звіт',exact:true}).waitFor();
      await page.waitForFunction(node => !node.isConnected, oldSecond);
      assert.equal(await startSecond.isVisible(),true);
      blocked.get(otherId)();
      await page.waitForFunction(node => !node.disabled, oldSecond);
      await second.getByRole('button',{name:'Створити звіт',exact:true}).waitFor({timeout:1500});
      assert.deepEqual(writes,[assignmentId,otherId]);
    } finally {
      for (const finish of blocked.values()) finish();
    }
  });
});
