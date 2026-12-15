const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('approving a material request routes it to the configured recipient for acknowledgment', async () => {
  const browser = await launchBrowser();
  const owner = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated' };
  const foreman = { id: '00000000-0000-4000-8000-000000000002', aud: 'authenticated' };
  const project = { id: '00000000-0000-4000-8000-000000000010', name: 'Об’єкт QA', status: 'active' };
  const request = { id: '00000000-0000-4000-8000-000000000011', material_name: 'Фарба', quantity: 5,
    unit: 'л', work_type: 'Фарбування', status: 'requested' };
  let manager = null;
  let assignment = null;
  let manual = null;
  const pending = { id: '00000000-0000-4000-8000-000000009880',
    material_name: 'Ґрунт без відповідального', quantity: 6, unit: 'л', status: 'approved' };
  let shipment = null;
  let supplier;
  let overrun = null;
  const estimateRow = '00000000-0000-4000-8000-000000000012';
  let estimateLink;

  const timestamp = '2026-12-12T09:00:00Z';
  const flows = [];

  async function openMaterials(user, role) {
    const flow = await openPage(browser, ({ method, pathname, body, searchParams }) => {
      if (method === 'POST' && pathname === '/auth/v1/token') {
        return { json: { access_token: 'mock-access', refresh_token: 'mock-refresh', expires_in: 3600, user } };
      }
      if (pathname === '/auth/v1/user') return { json: user };
      if (pathname.endsWith('/rpc/sbuild_set_material_request_manager')) {
        assert.equal(role, 'owner');
        assert.equal(body.p_project_id, project.id);
        manager = body.p_manager_id;
        return { json: true };
      }
      if (pathname.endsWith('/rpc/sbuild_manually_assign_material_request')) {
        assert.equal(role, 'owner');
        assert.deepEqual(body, { p_project_id: project.id, p_request_id: pending.id, p_manager_id: foreman.id });
        assert.equal(manual, null);
        manual = { request_id: pending.id, manager_id: foreman.id, assigned_at: timestamp,
          acknowledged_at: null, request: pending };
        return { json: true };
      }
      if (pathname.endsWith('/rpc/sbuild_acknowledge_material_request_assignment')) {
        assert.equal(user.id, manager);
        assert.equal(body.p_request_id, request.id);
        assignment.acknowledged_at = timestamp;
        return { json: true };
      }
      if (pathname.endsWith('/rpc/sbuild_material_request_manager_roster')) {
        return { json: [{ user_id: foreman.id, full_name: 'Виконроб QA' }] };
      }
      if (pathname.endsWith('/sbuild_material_estimate_consumption_warning')) {
        assert.equal(role, 'owner');
        assert.equal(searchParams.get('p_project_id'), project.id);
        assert.equal(searchParams.get('p_request_id'), request.id);
        return { json: [{ planned_quantity: '10', consumed_quantity: '9', unit: 'л', level: 'near' }] };
      }
      if (pathname.endsWith('/sbuild_material_estimate_candidates')) {
        assert.equal(role, 'owner');
        assert.equal(searchParams.get('p_request_id'), request.id);
        return { json: [{ estimate_item_id: estimateRow, description: 'Фарба для першого шару', unit: 'л' }] };
      }
      if (pathname.endsWith('/sbuild_link_material_request_estimate_item')) {
        assert.equal(role, 'owner');
        assert.deepEqual(body, { p_request_id: request.id, p_estimate_item_id: estimateRow });
        estimateLink = { estimate_item_id: estimateRow, linked_at: timestamp };
        return { json: request.id };
      }
      if (pathname.endsWith('/sbuild_propose_material_overrun')) {
        assert.equal(user.id, manager);
        assert.equal(body.p_request_id, request.id);
        assert.equal(body.p_extra_cents, 2545);
        overrun = { id: body.p_id, extra_cents: body.p_extra_cents, currency: 'UAH',
          reason: body.p_reason, status: 'proposed', proposed_by: user.id };
        return { json: overrun.id };
      }
      if (pathname.endsWith('/sbuild_review_material_overrun')) {
        assert.equal(role, 'owner');
        assert.equal(body.p_id, overrun.id);
        overrun = { ...overrun, status: body.p_outcome, review_reason: body.p_reason };
        return { json: overrun.id };
      }
      if (pathname.endsWith('/sbuild_project_supplier_directory')) {
        assert.equal(searchParams.get('p_project_id'), project.id);
        return { json: supplier && (role === 'owner' || !supplier.archived) ? [supplier] : [] };
      }
      if (pathname.endsWith('/sbuild_save_project_supplier')) {
        assert.equal(role, 'owner');
        assert.equal(body.p_project_id, project.id);
        assert.equal(body.p_expected_revision, supplier?.revision ?? 0);
        supplier = { supplier_id: body.p_supplier_id, name: body.p_name, archived: body.p_archived,
          revision: (supplier?.revision ?? 0) + 1 };
        return { json: supplier.revision };
      }
      if (pathname.endsWith('/sbuild_create_material_shipment_from_supplier')) {
        assert.equal(body.p_supplier_id, supplier.supplier_id);
        assert.equal(user.id, manager);
        assert.equal(body.p_request_id, request.id);
        assert.equal(body.p_priority, 'urgent');
        shipment = { id: body.p_id, request_id: body.p_request_id, supplier_name: supplier.name, delivery_on: body.p_delivery_on,
          priority: body.p_priority, status: 'planned', revision: 1 };
        return { json: shipment.id };
      }
      if (pathname.endsWith('/sbuild_advance_material_shipment')) {
        assert.equal(body.p_id, shipment.id);
        assert.equal(body.p_expected_revision, shipment.revision);
        shipment = { ...shipment, status: body.p_status, revision: shipment.revision + 1 };
        return { json: shipment.revision };
      }
      if (method === 'PATCH' && pathname.endsWith('/sbuild_material_requests')) {
        assert.equal(role, 'owner');
        assert.equal(searchParams.get('id'), 'eq.' + request.id);
        assert.equal(body.status, 'approved');
        request.status = body.status;
        assignment = { request_id: request.id, manager_id: manager, assigned_at: timestamp,
          acknowledged_at: null, request };
        return { json: [{ id: request.id }] };
      }
      if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
        if (pathname.endsWith('/sbuild_profiles')) return { json: [{ full_name: role, role, active: true }] };
        if (pathname.endsWith('/sbuild_projects')) return { json: [project] };
        if (pathname.endsWith('/sbuild_material_requests')) {
          if (searchParams.get('status') === 'eq.approved') {
            assert.equal(role, 'owner');
            assert.equal(searchParams.get('project_id'), 'eq.' + project.id);
            return { json: [
              ...(request.status === 'approved' ? [request] : []),
              pending,
            ] };
          }
          return { json: [request] };
        }
        if (pathname.endsWith('/sbuild_material_request_estimate_links')) {
          assert.equal(searchParams.get('request_id'), 'eq.' + request.id);
          return { json: estimateLink ? [estimateLink] : [] };
        }
        if (pathname.endsWith('/sbuild_material_estimate_movement_history')) return { json: [
          { created_at: timestamp, material_name: request.material_name, kind: 'issue', quantity: 10, unit: 'л' },
        ] };
        if (pathname.endsWith('/sbuild_material_overrun_history')) {
          assert.equal(searchParams.get('project_id'), 'eq.' + project.id);
          assert.equal(searchParams.get('request_id'), 'eq.' + request.id);
          return { json: overrun ? [overrun] : [] };
        }
        if (pathname.endsWith('/sbuild_material_shipments')) {
          assert.equal(searchParams.get('project_id'), 'eq.' + project.id);
          assert.ok(['eq.' + request.id, 'eq.' + pending.id, 'in.(' + request.id + ')',
            'in.(' + request.id + ',' + pending.id + ')'].includes(searchParams.get('request_id')));
          return { json: shipment ? [shipment] : [] };
        }
        if (pathname.endsWith('/sbuild_material_request_routes')) return { json: manager ? [{ manager_id: manager }] : [] };
        if (pathname.endsWith('/sbuild_material_request_assignments')) {
          assert.equal(searchParams.get('project_id'), 'eq.' + project.id);
          if (role !== 'owner') assert.equal(searchParams.get('manager_id'), 'eq.' + user.id);
          return { json: [assignment, manual].filter(row => row && (role === 'owner' || row.manager_id === user.id)) };
        }
        return { json: [] };
      }
    });
    flows.push(flow);
    const { page } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill(role + '@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('nav button[data-tab="reports"]').first().click();
    await page.locator('#sbuildMaterials > summary').click();
    await page.locator('#matRequests').filter({ hasText: request.material_name }).waitFor();
    await page.locator('summary').filter({ hasText: 'Передача заявок на закупівлю' }).click();
    return page;
  }

  try {
    const ownerPage = await openMaterials(owner, 'owner');
    const directory = ownerPage.locator('#projectSupplierDirectory');
    await directory.locator('summary').click();
    await directory.getByLabel('Назва постачальника').fill('Постачальник QA');
    await directory.getByRole('button', { name: 'Зберегти постачальника' }).click();
    await directory.getByText('Запис постачальника збережено.', { exact: true }).waitFor();
    await ownerPage.getByLabel('Відповідальний за нові погоджені заявки').selectOption(foreman.id);
    await ownerPage.getByRole('button', { name: 'Зберегти налаштування' }).click();
    await ownerPage.getByText('Налаштування збережено.').waitFor();
    await ownerPage.locator('#matRequests').getByRole('button', { name: 'Погодити', exact: true }).click();
    await ownerPage.getByText('Очікує підтвердження відповідального.').waitFor();
    await ownerPage.getByText('План закупівель', { exact: true }).click();
    await ownerPage.getByText('Ґрунт без відповідального · 6 л', { exact: true }).waitFor();

    assert.equal(await ownerPage.getByRole('button', { name: 'Підтвердити отримання заявки' }).count(), 0);

    const link = ownerPage.locator('[data-material-estimate-link]');
    await link.locator('summary').click();
    await link.getByLabel('Погоджена позиція').selectOption(estimateRow);
    ownerPage.once('dialog', dialog => dialog.accept());
    await link.getByRole('button', { name: 'Прив’язати точний рядок' }).click();
    await link.getByText('Прив’язку збережено.', { exact: true }).waitFor();
    await link.getByText('Підтверджене використання після прив’язування: 9 / 10 л · Досягнуто 90% ліміту', { exact: true }).waitFor();
    const foremanPage = await openMaterials(foreman, 'foreman');
    await foremanPage.getByRole('button', { name: 'Підтвердити отримання заявки' }).click();
    await foremanPage.getByText('Отримання підтверджено.').waitFor();
    assert.equal(await foremanPage.getByLabel('Відповідальний за нові погоджені заявки').count(), 0);
    assert.equal(assignment.acknowledged_at, timestamp);
    await foremanPage.getByText('Доставка матеріалів', { exact: true }).click();
    const supplierSelect = foremanPage.locator('[data-material-shipment]').getByLabel('Постачальник із довідника');
    await supplierSelect.selectOption(supplier.supplier_id);
    await foremanPage.getByLabel('Планова дата доставки').fill('2026-12-13');
    await foremanPage.locator('[data-material-shipment]').getByLabel('Терміновість').selectOption('urgent');
    await foremanPage.getByRole('button', { name: 'Запланувати доставку' }).click();
    await foremanPage.getByText('Постачальник QA · 2026-12-13 · Термінова · Заплановано').waitFor();
    await foremanPage.getByText('План закупівель', { exact: true }).click();
    assert.equal(await foremanPage.getByText('Погоджені заявки без відповідального', { exact: true }).count(), 0);

    await foremanPage.getByText('2026-12-13 · Фарба · Постачальник QA · термінова').waitFor();
    await foremanPage.getByRole('button', { name: 'Позначити відправлення' }).click();
    await foremanPage.getByRole('button', { name: 'Позначити доставку' }).click();
    await foremanPage.getByText('Постачальник QA · 2026-12-13 · Термінова · Доставлено').waitFor();
    await foremanPage.getByText('2026-12-13 · Фарба · Постачальник QA · термінова').waitFor({ state: 'detached' });
    await foremanPage.getByText('Історія постачальників', { exact: true }).click();
    await foremanPage.locator('summary').filter({ hasText: /^Постачальник QA$/ }).click();
    await foremanPage.getByText('2026-12-13 · Фарба · Доставлено', { exact: true }).waitFor();
    await directory.getByRole('button', { name: 'Редагувати постачальника' }).click();
    await directory.getByLabel('Назва постачальника').fill('Нова назва QA');
    await directory.getByLabel('Архівний постачальник').check();
    await directory.getByRole('button', { name: 'Зберегти постачальника' }).click();
    await directory.getByText('Нова назва QA · В архіві', { exact: true }).waitFor();
    assert.equal(shipment.supplier_name, 'Постачальник QA');
    assert.equal(request.status, 'approved');
    const purchaserOverrun = foremanPage.locator('[data-material-overrun]');
    await purchaserOverrun.locator('summary').click();
    await purchaserOverrun.getByLabel('Додаткові витрати, грн').fill('25,45');
    await purchaserOverrun.getByLabel('Підстава перевитрати').fill('Уточнений рахунок постачальника');
    await purchaserOverrun.getByRole('button', { name: 'Подати запит на перевитрату' }).click();
    await purchaserOverrun.getByText(/На розгляді · Уточнений рахунок/).waitFor();
    const ownerOverrun = ownerPage.locator('[data-material-overrun]');
    await ownerOverrun.locator('summary').click();
    await ownerOverrun.getByLabel('Підстава рішення').fill('Суму звірено');
    await ownerOverrun.getByRole('button', { name: 'Погодити перевитрату' }).click();
    await ownerOverrun.getByText('Суму звірено', { exact: true }).waitFor();
    assert.equal(overrun.status, 'accepted');
    assert.equal(request.status, 'approved');
    assert.ok(flows.every(flow => !flow.seen.some(({ pathname }) => pathname.endsWith('/sbuild_record_inventory_once'))));
    const pendingRow = ownerPage.getByRole('listitem').filter({ hasText: 'Ґрунт без відповідального · 6 л' });
    assert.equal(await pendingRow.getByRole('button', { name: 'Передати заявку' }).isDisabled(), true);
    await pendingRow.getByLabel('Відповідальний за заявку').selectOption(foreman.id);
    await pendingRow.getByRole('button', { name: 'Передати заявку' }).click();
    await ownerPage.getByText('Заявку передано.', { exact: true }).waitFor();
    await ownerPage.getByText(/Ґрунт без відповідального · 6 л · Виконроб QA · Передано/).waitFor();
    assert.equal(await ownerPage.getByRole('button', { name: 'Передати заявку' }).count(), 0);
    assert.equal(await foremanPage.getByRole('button', { name: 'Передати заявку' }).count(), 0);
    assert.equal(flows[0].seen.filter(row => row.pathname.endsWith('/sbuild_manually_assign_material_request')).length, 1);
    for (const flow of flows) flow.assertClean();
  } finally {
    await browser.close();
  }
});
