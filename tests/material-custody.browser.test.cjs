const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('issues to a named worker, records usage and returns stock against an approved request', async () => {
  const browser = await launchBrowser();
  const owner = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated' };
  const worker = { id: '00000000-0000-4000-8000-000000000002', aud: 'authenticated' };
  const project = { id: '00000000-0000-4000-8000-000000000010', name: 'Склад А', status: 'active' };
  const zone = { id: '00000000-0000-4000-8000-000000000011', name: 'Зона А' };
  const request = {
    id: '00000000-0000-4000-8000-000000000020', material_name: 'Суміш', quantity: 10,
    unit: 'міш.', work_type: 'Оздоблення', status: 'approved', zone_id: zone.id
  };
  const movement = '00000000-0000-4000-8000-000000000021';
  let issue;
  let stock = 10;
  const operations = new Set();
  const issueCalls = [];
  const settlements = [];
  const flows = [];

  async function openMaterials(user, role) {
    const flow = await openPage(browser, ({ method, pathname, body, searchParams }) => {
      if (method === 'POST' && pathname === '/auth/v1/token') {
        return { json: { access_token: 'mock-access', refresh_token: 'mock-refresh', expires_in: 3600, user } };
      }
      if (pathname === '/auth/v1/user') return { json: user };
      if (pathname.endsWith('/rpc/sbuild_work_assignment_roster')) {
        return { json: [{ user_id: worker.id, full_name: 'Працівник QA' }] };
      }
      if (pathname.endsWith('/rpc/sbuild_issue_material_to_worker')) {
        issueCalls.push(body);
        if (!operations.has(body.p_operation_id)) {
          operations.add(body.p_operation_id);
          issue = {
            movement_id: movement, worker_id: body.p_worker_id, zone_id: body.p_zone_id,
            material_name: body.p_material_name, unit: body.p_unit,
            quantity: body.p_quantity, settled_quantity: 0
          };
          stock -= body.p_quantity;
          return { status: 503, json: { message: 'Підтвердження втрачено' } };
        }
        return { json: movement };
      }
      if (pathname.endsWith('/rpc/sbuild_settle_worker_material')) {
        settlements.push({ actor: user.id, ...body });
        issue.settled_quantity += body.p_quantity;
        if (body.p_kind === 'return') stock += body.p_quantity;
        return { json: true };
      }
      if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
        if (pathname.endsWith('/sbuild_profiles')) return { json: [{ full_name: role, role, active: true }] };
        if (pathname.endsWith('/sbuild_projects')) return { json: [project] };
        if (pathname.endsWith('/sbuild_zones')) return { json: [zone] };
        if (pathname.endsWith('/sbuild_material_requests')) return { json: [request] };
        if (pathname.endsWith('/sbuild_inventory_balances')) {
          return { json: [{ material_name: request.material_name, unit: request.unit, quantity: stock }] };
        }
        if (pathname.endsWith('/sbuild_material_worker_issues')) {
          assert.equal(searchParams.get('project_id'), 'eq.' + project.id);
          if (role === 'worker') assert.equal(searchParams.get('worker_id'), 'eq.' + worker.id);
          return { json: issue ? [issue] : [] };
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
    await page.locator('#matStock').filter({ hasText: 'Суміш' }).waitFor();
    await page.locator('summary').filter({ hasText: 'Матеріали у працівників' }).click();
    return page;
  }

  try {
    const managerPage = await openMaterials(owner, 'owner');
    const issueForm = managerPage.getByRole('group', { name: 'Видати матеріал працівнику' });
    await issueForm.getByLabel('Працівник').selectOption(worker.id);
    await issueForm.getByLabel('Погоджена заявка').selectOption(request.id);
    assert.equal(await issueForm.getByLabel('Зона').inputValue(), zone.id);
    await issueForm.getByLabel('Кількість').fill('3');
    await issueForm.getByLabel('Ціна закупівлі').fill('40');
    await issueForm.getByLabel('Ціна замовнику').fill('55');
    await issueForm.getByRole('button', { name: 'Видати' }).click();
    await managerPage.getByRole('button', { name: /Повторити видачу/ }).click();
    const receivedBalance = managerPage.locator('#matStock tbody tr').filter({
      has: managerPage.getByRole('rowheader', {name: 'Суміш', exact:true}),
    });
    await receivedBalance.getByRole('cell', {name: '7', exact:true}).waitFor();
    assert.deepEqual(await receivedBalance.getByRole('cell').allTextContents(), ['7', 'міш.']);
    assert.deepEqual(issueCalls[0], issueCalls[1]);
    assert.deepEqual(issueCalls[0], {
      p_operation_id: issueCalls[0].p_operation_id, p_project_id: project.id, p_zone_id: zone.id,
      p_worker_id: worker.id, p_material_name: 'Суміш', p_unit: 'міш.', p_quantity: 3,
      p_request_id: request.id, p_purchase_price: 40, p_customer_price: 55
    });

    const workerPage = await openMaterials(worker, 'worker');
    const consume = workerPage.locator('form').filter({ has: workerPage.getByRole('button', { name: 'Записати витрату' }) });
    await consume.getByLabel('Кількість').fill('2');
    await consume.getByRole('button').click();
    await workerPage.locator('p').filter({ hasText: 'Суміш · 1 міш.' }).waitFor();
    assert.equal(await workerPage.getByRole('button', { name: 'Повернути на склад' }).count(), 0);
    assert.equal(stock, 7);

    const returnPage = await openMaterials(owner, 'owner');
    const returnForm = returnPage.locator('form').filter({ has: returnPage.getByRole('button', { name: 'Повернути на склад' }) });
    await returnForm.getByLabel('Кількість').fill('1');
    await returnForm.getByRole('button').click();
    const returnedBalance = returnPage.locator('#matStock tbody tr').filter({
      has: returnPage.getByRole('rowheader', {name: 'Суміш', exact:true}),
    });
    await returnedBalance.getByRole('cell', {name: '8', exact:true}).waitFor();
    assert.deepEqual(await returnedBalance.getByRole('cell').allTextContents(), ['8', 'міш.']);
    assert.deepEqual(settlements.map(({ actor, p_kind, p_quantity }) => [actor, p_kind, p_quantity]),
      [[worker.id, 'consume', 2], [owner.id, 'return', 1]]);
    for (const flow of flows) flow.assertClean();
  } finally {
    await browser.close();
  }
});

test('refreshing custody keeps a worker’s unsent usage only for the same project and issue',async()=>{
  const browser=await launchBrowser();
  const flow=await openPage(browser,()=>{throw Error('No backend request expected');});
  try {
    const {page}=flow;
    const url=siteOrigin+'/qa-custody-draft.html';
    await page.route(url,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><main></main>'}));
    await page.goto(url);
    await page.evaluate(async()=>{
      const {mountMaterialCustody}=await import('/modules/material-custody-ui.js');
      let project='A';
      const rows={A:{movement_id:'a',material_name:'Матеріал А',quantity:5,settled_quantity:1,worker_id:'worker',unit:'кг'},
        B:{movement_id:'b',material_name:'Матеріал Б',quantity:5,settled_quantity:0,worker_id:'worker',unit:'кг'}};
      const db={from(){
        let selected;
        return {select(){return this;},eq(field,value){if(field==='project_id')selected=value;return this;},
          order(){return this;},then(resolve){return Promise.resolve({data:[rows[selected]]}).then(resolve);}};
      },async rpc(){throw Error('No issuance, expense or return expected');}};
      const controller=mountMaterialCustody(db,document.querySelector('main'),()=>({actor:'worker',project,role:'worker'}));
      globalThis.updateBalance=async()=>{rows.A.settled_quantity=4;await controller.refresh();};
      globalThis.selectProject=async value=>{project=value;await controller.refresh();};
      await controller.refresh();
    });
    const qty=page.getByRole('spinbutton',{name:'Кількість'});
    await qty.fill('2.5');
    assert.equal(await qty.getAttribute('max'),'4.000');
    await page.evaluate(()=>globalThis.updateBalance());
    assert.equal(await qty.inputValue(),'2.5');
    assert.equal(await qty.getAttribute('max'),'1.000');
    assert.equal(await qty.evaluate(node=>node.validity.rangeOverflow),true);
    await page.evaluate(()=>globalThis.selectProject('B'));
    assert.equal(await qty.inputValue(),'');
    assert.match(await page.locator('main').innerText(),/Матеріал Б/);
    flow.assertClean();
  } finally {await flow.context.close();await browser.close();}
});
