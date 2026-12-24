const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('delegated foreman only sees server-eligible reports and finalizes through the RPC', async () => {
  const browser = await launchBrowser();
  const actor = { id: '10000000-0000-4000-8000-000000000001', aud: 'authenticated' };
  const project = { id: '10000000-0000-4000-8000-000000000002', name: 'Окремий об’єкт' };
  const allowed = { id: '10000000-0000-4000-8000-000000000003', description: 'Доступний звіт', status: 'submitted', approval_route: 'direct' };
  const denied = { id: '10000000-0000-4000-8000-000000000004', description: 'Чужий етап' };
  const writes = [];
  const flow = await openPage(browser, ({ method, pathname, body, searchParams }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') return { json: {
      access_token: 'synthetic', refresh_token: 'synthetic', expires_in: 3600, user: actor,
    } };
    if (method === 'GET' && pathname === '/auth/v1/user') return { json: actor };
    if (method === 'POST' && pathname.endsWith('/sbuild_can_finalize_work_report')) return { json: body.p_report_id === allowed.id };
    if (method === 'POST' && pathname.endsWith('/sbuild_finalize_work_report')) {
      writes.push(body);
      return { json: true };
    }
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
      if (pathname.endsWith('/sbuild_profiles')) return { json: [{ full_name: 'Виконроб QA', role: 'foreman', active: true }] };
      if (pathname.endsWith('/sbuild_projects')) return { json: [project] };
      if (pathname.endsWith('/sbuild_work_reports') && searchParams.has('or')) {
        assert.match(searchParams.get('or'), /status\.eq\.submitted,approval_route\.eq\.direct/);
        assert.match(searchParams.get('or'), /status\.eq\.foreman_approved,approval_route\.eq\.two_stage/);
        return { json: writes.length ? [] : [allowed, denied] };
      }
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
    await page.locator('nav [data-tab=reports]').click();
    const panel = page.locator('#reportDelegation');
    await panel.locator('summary').click();
    const finalize = panel.getByRole('button', { name: 'Остаточно погодити: Доступний звіт' });
    await finalize.waitFor();
    assert.equal(await panel.getByRole('button', { name: /Чужий етап/ }).count(), 0);
    assert.equal(await panel.getByRole('button', { name: 'Надати повноваження' }).count(), 0);
    page.once('dialog', dialog => dialog.accept());
    await finalize.click();
    await panel.getByRole('status').getByText(/Немає доступних звітів/).waitFor();
    assert.deepEqual(writes, [{ p_report_id: allowed.id }]);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('director enables direct approval for new reports using the project route form', async () => {
  const browser = await launchBrowser();
  const actor = { id: '10000000-0000-4000-8000-000000000011', aud: 'authenticated' };
  const project = { id: '10000000-0000-4000-8000-000000000012', name: 'Об’єкт маршруту' };
  const report = { id: '10000000-0000-4000-8000-000000000013', description: 'Прямий звіт',
    project_id: project.id, worker_id: '10000000-0000-4000-8000-000000000014',
    status: 'submitted', approval_route: 'direct', quantity: 1, unit: 'шт', work_date: '2026-11-30' };
  const writes = [];
  const approvals = [];
  let current = 'two_stage';
  const flow = await openPage(browser, ({ method, pathname, body }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') return { json: {
      access_token: 'synthetic', refresh_token: 'synthetic', expires_in: 3600, user: actor,
    } };
    if (method === 'GET' && pathname === '/auth/v1/user') return { json: actor };
    if (method === 'POST' && pathname.endsWith('/sbuild_get_work_approval_route')) return { json: current };
    if (method === 'POST' && pathname.endsWith('/sbuild_set_work_approval_route')) {
      writes.push(body);
      current = body.p_route;
      return { json: true };
    }
    if (method === 'POST' && pathname.endsWith('/sbuild_work_assignment_roster')) return { json: [] };
    if (method === 'POST' && pathname.endsWith('/sbuild_can_finalize_work_report')) return { json: true };
    if (method === 'POST' && pathname.endsWith('/sbuild_finalize_work_report')) {
      approvals.push(body);
      return { json: true };
    }
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
      if (pathname.endsWith('/sbuild_profiles')) return { json: [{ full_name: 'Директор QA', role: 'owner', active: true }] };
      if (pathname.endsWith('/sbuild_projects')) return { json: [project] };
      if (pathname.endsWith('/sbuild_work_reports')) return { json: approvals.length ? [] : [report] };
      return { json: [] };
    }
  });
  try {
    const { page } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill('director@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('nav [data-tab=reports]').click();
    const panel = page.locator('#reportDelegation');
    await panel.locator('summary').click();
    const form = panel.locator('[data-approval-route]');
    await form.getByLabel('Маршрут погодження нових звітів').selectOption('direct');
    await form.getByLabel('Підстава зміни маршруту').fill('Рішення директора');
    await Promise.all([
      page.waitForResponse(response => response.url().endsWith('/sbuild_set_work_approval_route') && response.ok()),
      form.getByRole('button', { name: 'Зберегти маршрут' }).click(),
    ]);
    await page.waitForFunction(() => {
      const form = document.querySelector('[data-approval-route]');
      return !form.hidden && form.elements.route.value === 'direct' && !form.elements.routeReason.value;
    });
    assert.deepEqual(writes, [{ p_project_id: project.id, p_route: 'direct', p_reason: 'Рішення директора' }]);
    await page.locator('#reports summary').filter({ hasText: /^Звіти та погодження$/ }).click();
    const list = page.locator('#reportList');
    const direct = list.getByRole('button', { name: 'Остаточно погодити напряму' });
    await direct.waitFor();
    assert.equal(await list.getByRole('button', { name: 'Погодити виконробом' }).count(), 0);
    page.once('dialog', dialog => dialog.accept());
    await direct.click();
    await direct.waitFor({ state: 'hidden' });
    assert.deepEqual(approvals, [{ p_report_id: report.id }]);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('foreman finalizes selected rows within one project and sees partial outcomes', async () => {
  const browser = await launchBrowser();
  const actor = { id: '10000000-0000-4000-8000-000000000071', aud: 'authenticated' };
  const project = { id: '10000000-0000-4000-8000-000000000072', name: 'Об’єкт групової перевірки' };
  const otherProject = { id: '10000000-0000-4000-8000-000000000073', name: 'Інший об’єкт' };
  const accepted = { id: '10000000-0000-4000-8000-000000000074', description: 'Готова стіна' };
  const blocked = { id: '10000000-0000-4000-8000-000000000075', description: 'Потрібне фото' };
  const denied = { id: '10000000-0000-4000-8000-000000000076', description: 'Недоступний звіт' };
  const other = { id: '10000000-0000-4000-8000-000000000077', description: 'Звіт другого об’єкта' };
  const extra = Array.from({ length: 24 }, (_, index) => ({
    id: '10000000-0000-4000-8000-' + String(100 + index).padStart(12, '0'),
    description: 'Додатковий звіт ' + (index + 1),
  }));
  const writes = [];
  let completed = false;
  let releaseBatch;
  const responseGate = new Promise(resolve => { releaseBatch = resolve; });
  const flow = await openPage(browser, async ({ method, pathname, body, searchParams }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') return { json: {
      access_token: 'synthetic', refresh_token: 'synthetic', expires_in: 3600, user: actor,
    } };
    if (method === 'GET' && pathname === '/auth/v1/user') return { json: actor };
    if (method === 'POST' && pathname.endsWith('/sbuild_can_finalize_work_report')) {
      return { json: body.p_report_id !== denied.id };
    }
    if (method === 'POST' && pathname.endsWith('/sbuild_finalize_work_reports')) {
      writes.push(body);
      await responseGate;
      completed = true;
      return { json: [
        { report_id: accepted.id, outcome: 'approved' },
        { report_id: blocked.id, outcome: 'blocked' },
      ] };
    }
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
      if (pathname.endsWith('/sbuild_profiles')) return { json: [{ full_name: 'Виконроб QA', role: 'foreman', active: true }] };
      if (pathname.endsWith('/sbuild_projects')) return { json: [project, otherProject] };
      if (pathname.endsWith('/sbuild_work_reports') && searchParams.has('or')) {
        if (searchParams.get('project_id') === 'eq.' + otherProject.id) return { json: [other] };
        return { json: completed ? [blocked] : [accepted, blocked, denied, ...extra] };
      }
      return { json: [] };
    }
  });
  try {
    const { page } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill('foreman@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('nav [data-tab=reports]').click();
    const panel = page.locator('#reportDelegation');
    await panel.locator('summary').click();

    const projectPicker = panel.locator('[data-delegation-project]');
    const selectReport = description => panel.getByRole('checkbox', { name: 'Вибрати: ' + description, exact: true });
    const approve = panel.getByRole('button', { name: 'Погодити вибрані звіти' });
    await projectPicker.selectOption(otherProject.id);
    await selectReport(other.description).check();
    await projectPicker.selectOption(project.id);
    await selectReport(accepted.description).waitFor();
    assert.equal(await selectReport(other.description).count(), 0);
    assert.equal(await selectReport(denied.description).count(), 0);
    assert.equal(await approve.isDisabled(), true);
    await selectReport(accepted.description).check();
    await selectReport(blocked.description).check();
    for (const report of extra.slice(0, 23)) await selectReport(report.description).check();
    assert.equal(await selectReport(extra[23].description).isDisabled(), true);
    for (const report of extra.slice(0, 23)) await selectReport(report.description).uncheck();
    assert.equal(await selectReport(extra[23].description).isDisabled(), false);


    let prompt;
    page.once('dialog', async dialog => {
      prompt = dialog.message();
      await dialog.accept();
    });
    await approve.click();
    await panel.getByRole('status').getByText('Погоджуємо вибрані звіти…').waitFor();
    assert.match(prompt, /\(2\).*Об’єкт групової перевірки/);
    assert.equal(await projectPicker.isDisabled(), true);
    assert.equal(await approve.isDisabled(), true);
    assert.equal(await selectReport(blocked.description).isDisabled(), true);
    assert.equal(await panel.getByRole('button', { name: 'Остаточно погодити: Готова стіна' }).isDisabled(), true);

    releaseBatch();
    await panel.getByRole('status').getByText('Погоджено звітів: 1 з 2.').waitFor();
    const results = panel.getByRole('list', { name: 'Результати групового погодження' });
    await results.getByText('Готова стіна · Погоджено', { exact: true }).waitFor();
    await results.getByText('Потрібне фото · Не пройдено обов’язкову перевірку', { exact: true }).waitFor();
    assert.deepEqual(writes, [{ p_project_id: project.id, p_report_ids: [accepted.id, blocked.id] }]);
    await page.waitForFunction(() => !document.querySelector('[data-delegation-project]').disabled);
    assert.equal(await selectReport(accepted.description).count(), 0);
    assert.equal(await selectReport(blocked.description).isDisabled(), false);
    flow.assertClean();
  } finally {
    releaseBatch();
    await flow.context.close();
    await browser.close();
  }
});

test('confirmed bulk approval stays visible during and after a failed candidate refresh', async () => {
  const browser = await launchBrowser();
  const actor = { id: '10000000-0000-4000-8000-000000000251', aud: 'authenticated' };
  const project = { id: '10000000-0000-4000-8000-000000000252', name: 'Перший об’єкт' };
  const other = { id: '10000000-0000-4000-8000-000000000253', name: 'Другий об’єкт' };
  const report = { id: '10000000-0000-4000-8000-000000000254', description: 'Готове приміщення' };
  const writes = [];
  let enterRefresh, releaseRefresh;
  const refreshing = new Promise(resolve => { enterRefresh = resolve; });
  const response = new Promise(resolve => { releaseRefresh = resolve; });
  const flow = await openPage(browser, async ({ method, pathname, body, searchParams }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') return { json: {
      access_token: 'synthetic', refresh_token: 'synthetic', expires_in: 3600, user: actor,
    } };
    if (method === 'GET' && pathname === '/auth/v1/user') return { json: actor };
    if (method === 'POST' && pathname.endsWith('/sbuild_can_finalize_work_report')) return { json: true };
    if (method === 'POST' && pathname.endsWith('/sbuild_finalize_work_reports')) {
      writes.push(body);
      return { json: [{ report_id: report.id, outcome: 'approved' }] };
    }
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
      if (pathname.endsWith('/sbuild_profiles')) return { json: [{ full_name: 'Виконроб QA', role: 'foreman', active: true }] };
      if (pathname.endsWith('/sbuild_projects')) return { json: [project, other] };
      if (pathname.endsWith('/sbuild_work_reports') && searchParams.has('or')) {
        if (searchParams.get('project_id') === 'eq.' + other.id) return { json: [] };
        if (!writes.length) return { json: [report] };
        enterRefresh();
        await response;
        return { status: 400, json: { code: 'P0001', message: 'Synthetic read failure' } };
      }
      return { json: [] };
    }
  });
  try {
    const { page } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill('foreman@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('nav [data-tab=reports]').click();
    const panel = page.locator('#reportDelegation');
    await panel.locator('summary').click();
    await panel.getByRole('checkbox', { name: 'Вибрати: ' + report.description }).check();
    page.once('dialog', dialog => dialog.accept());
    await panel.getByRole('button', { name: 'Погодити вибрані звіти' }).click();
    await refreshing;
    const results = panel.getByRole('list', { name: 'Результати групового погодження' });
    const confirmed = results.getByText(report.description + ' · Погоджено', { exact: true });
    await confirmed.waitFor({ timeout: 1500 });
    releaseRefresh();
    const status = panel.getByRole('status');
    await status.getByText(/Погоджено звітів: 1 з 1.*Не вдалося оновити список/).waitFor();
    assert.equal(await confirmed.isVisible(), true);
    const projectPicker = panel.locator('[data-delegation-project]');
    await projectPicker.selectOption(other.id);
    await results.waitFor({ state: 'hidden' });
    assert.deepEqual(writes, [{ p_project_id: project.id, p_report_ids: [report.id] }]);
    flow.assertClean();
  } finally {
    releaseRefresh();
    await flow.context.close();
    await browser.close();
  }
});

test('switching approval language keeps selected reports and translates confirmed outcomes in place', async () => {
  const browser=await launchBrowser();
  const flow=await openPage(browser,()=>{throw Error('No external service expected');});
  try {
    const {page}=flow;
    const route=siteOrigin+'/qa-delegation-language.html';
    await page.route(route, request=>request.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html>
      <details open><summary>QA</summary><select data-delegation-project></select>
      <form data-delegation-grant hidden></form><form data-approval-route hidden></form>
      <p role="status"></p><ul data-delegation-current></ul><div data-delegation-reports></div></details>`}));
    await page.goto(route);
    await page.evaluate(async()=>{
      const {mountReportDelegation}=await import('/modules/report-delegation.js');
      const {getAppLanguage,mountAppLanguage}=await import('/modules/app-language.js');
      const i18n=getAppLanguage() ?? mountAppLanguage();
      window.setLang=code=>i18n.setLanguage(code);
      const reports=[{id:'one',description:'Звіт A'},{id:'two',description:'Звіт B'}];
      window.calls=[];
      let finalized=false;
      const db={
        from(){return {select(){return this;},eq(){return this;},or(){return this;},limit(){
          window.calls.push('read');
          return {data:finalized ? [] : reports};
        }};},
        async rpc(name,body) {
          window.calls.push([name,body]);
          if (name==='sbuild_can_finalize_work_report') return {data:true};
          if (name==='sbuild_finalize_work_reports') {
            finalized=true;
            return {data:[{report_id:'one',outcome:'approved'},{report_id:'two',outcome:'blocked'}]};
          }
          throw Error('Unexpected write');
        }
      };
      const panel=document.querySelector('details');
      const getState=()=>({user:{id:'actor'},profile:{active:true,role:'foreman'},projects:[{id:'project',name:'Об’єкт А'}]});
      const controller=mountReportDelegation(db,panel,getState,async()=>true);
      controller.sync();
      panel.querySelector('select').dispatchEvent(new Event('change'));
    });
    await page.getByRole('checkbox',{name:'Вибрати: Звіт A',exact:true}).check();
    await page.getByRole('checkbox',{name:'Вибрати: Звіт B',exact:true}).check();
    const before=await page.evaluate(()=>window.calls);
    await page.evaluate(()=>window.setLang('en'));
    assert.equal(await page.getByRole('checkbox',{name:'Select: Звіт A',exact:true}).count(),1);
    assert.equal(await page.getByRole('checkbox',{name:'Select: Звіт A',exact:true}).isChecked(),true);
    assert.equal(await page.getByRole('checkbox',{name:'Select: Звіт B',exact:true}).isChecked(),true);
    assert.equal(await page.getByText('Selected 2 of 25 reports.',{exact:true}).count(),1);
    assert.deepEqual(await page.evaluate(()=>window.calls),before);
    let confirmation;
    page.once('dialog',async dialog=>{confirmation=dialog.message();await dialog.accept();});
    await page.getByRole('button',{name:'Approve selected reports',exact:true}).click();
    await page.getByText('Звіт B · Required check did not pass',{exact:true}).waitFor();
    assert.equal(confirmation,'Final approval for selected reports (2) on project «Об’єкт А»?');
    assert.equal(await page.getByRole('status').textContent(),'Approved 1 of 2 reports.');
    const after=await page.evaluate(()=>window.calls);
    await page.evaluate(()=>window.setLang('ru'));
    assert.equal(await page.getByText('Звіт B · Обязательная проверка не пройдена',{exact:true}).count(),1);
    assert.equal(await page.getByRole('status').textContent(),'Согласовано отчётов: 1 из 2.');
    assert.deepEqual(await page.evaluate(()=>window.calls),after);
    assert.deepEqual(after.filter(call=>call[0]==='sbuild_finalize_work_reports'),[
      ['sbuild_finalize_work_reports',{p_project_id:'project',p_report_ids:['one','two']}]
    ]);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('a temporary report approval grant keeps the same request until its exact UUID is confirmed', async()=>{
 const browser=await launchBrowser();
 const owner={id:'10000000-0000-4000-8000-000000000511',aud:'authenticated'};
 const project={id:'10000000-0000-4000-8000-000000000512',name:'Об’єкт делегування'};
 const delegate='10000000-0000-4000-8000-000000000513';
 const attempts=[];
 let actual;
 const flow=await openPage(browser,({method,pathname,body})=>{
  if(pathname==='/auth/v1/token')return {json:{access_token:'synthetic',refresh_token:'synthetic',expires_in:3600,user:owner}};
  if(pathname==='/auth/v1/user')return {json:owner};
  if(pathname.endsWith('/sbuild_profiles'))return {json:[{full_name:'Власник QA',role:'owner',active:true}]};
  if(pathname.endsWith('/sbuild_projects'))return {json:[project]};
  if(pathname.endsWith('/sbuild_work_assignment_roster'))return {json:[{user_id:delegate,full_name:'Тестовий виконроб'}]};
  if(pathname.endsWith('/sbuild_get_work_approval_route'))return {json:'two_stage'};
  if(pathname.endsWith('/sbuild_final_approval_delegations'))return {json:actual?[actual]:[]};
  if(pathname.endsWith('/sbuild_grant_final_approval_delegation')){
   attempts.push(body);
   if(attempts.length===1)return {json:null};
   if(attempts.length===2)return {json:'10000000-0000-4000-8000-000000000599'};
   actual={id:body.p_delegation_id,delegate_id:delegate,starts_at:body.p_starts_at,ends_at:body.p_ends_at,revoked_at:null};
   return {json:actual.id};
  }
  if(method==='GET'&&pathname.startsWith('/rest/v1/'))return {json:[]};
 });
 try{
  const {page}=flow;
  await page.goto(siteOrigin+'/app.html');
  await page.waitForFunction(()=>typeof document.querySelector('#login').onsubmit==='function');
  await page.locator('#email').fill('delegation@example.invalid');
  await page.locator('#password').fill('mock-password');
  await page.locator('#login button').first().click();
  await page.locator('nav [data-tab=reports]').click();
  const panel=page.locator('#reportDelegation');
  await panel.locator('summary').click();
  const form=panel.locator('[data-delegation-grant]');
  await form.locator('[name=delegate]').selectOption(delegate);
  await form.locator('[name=starts]').fill('2027-01-02T09:00');
  await form.locator('[name=ends]').fill('2027-01-02T17:00');
  const reason=form.locator('[name=reason]');
  await reason.fill('Черговий виконроб, синтетична перевірка');
  const grant=form.getByRole('button',{name:'Надати повноваження'});
  for(let i=0;i<2;i++){
   await Promise.all([page.waitForResponse(response=>response.url().endsWith('/sbuild_grant_final_approval_delegation')),grant.click()]);
   await page.waitForFunction(()=>!document.querySelector('[data-delegation-project]').disabled);
   assert.equal(await reason.inputValue(),'Черговий виконроб, синтетична перевірка');
   assert.match(await panel.getByRole('status').textContent(),/Не вдалося підтвердити/);
   assert.equal(await panel.locator('[data-delegation-current] li').count(),0);
  }
  await grant.click();
  await panel.locator('[data-delegation-current] li').filter({hasText:'Тестовий виконроб'}).waitFor();
  assert.match(attempts[0].p_delegation_id,/^[0-9a-f-]{36}$/i);
  assert.deepEqual(attempts,Array(3).fill(attempts[0]));
  assert.equal(await reason.inputValue(),'');
  flow.assertClean();
 }finally{await flow.context.close();await browser.close();}
});
