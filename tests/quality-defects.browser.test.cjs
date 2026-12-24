const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('manager registers, assigns and reviews a defect within the selected project', async () => {
  const browser = await launchBrowser();
  const actor = { id: '10000000-0000-4000-8000-000000000001', aud: 'authenticated' };
  const project = { id: '10000000-0000-4000-8000-000000000002', name: 'Тестовий об’єкт', status: 'active' };
  const zone = { id: '10000000-0000-4000-8000-000000000003', name: 'Кімната' };
  const person = { user_id: '10000000-0000-4000-8000-000000000004', full_name: 'Виконавець' };
  const report = { id: '10000000-0000-4000-8000-000000000005', zone_id: zone.id, description: 'Підготовка основи' };
  const writes = [];
  const historyRequests = [];
  let defect;
  const flow = await openPage(browser, ({ method, pathname, body, searchParams }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') {
      return { json: { access_token: 'test', refresh_token: 'test', expires_in: 3600, user: actor } };
    }
    if (method === 'GET' && pathname === '/auth/v1/user') return { json: actor };
    if (method === 'POST' && pathname.endsWith('/sbuild_work_assignment_roster')) return { json: [person] };
    if (method === 'POST' && pathname.endsWith('/sbuild_open_quality_defect')) {
      writes.push(body);
      defect = { id: body.p_defect_id, title: body.p_title, description: body.p_description, zone_id: body.p_zone_id, report_id: body.p_report_id, status: 'opened', revision: 1 };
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
      if (pathname.endsWith('/sbuild_work_reports')) return { json: [report] };
      if (pathname.endsWith('/sbuild_quality_defect_events')) {
        historyRequests.push(searchParams.get('defect_id'));
        return { json: [
          { revision: 4, created_at: '2026-12-03T11:10:00Z', new_status: 'accepted', note: 'Перевірено' },
          { revision: 1, created_at: '2026-12-03T11:00:00Z', new_status: 'opened' },
        ] };
      }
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
    await panel.locator(':scope > summary').click();
    await panel.locator('[name=zone]').selectOption(zone.id);
    await panel.locator('[name=report]').selectOption(report.id);
    await panel.locator('[name=title]').fill('Нерівна основа');
    await panel.locator('[name=description]').fill('Зафіксовано під час перевірки');
    await panel.getByRole('button', { name: 'Зареєструвати дефект' }).click();
    await panel.getByLabel('Призначити виконавця').selectOption(person.user_id);
    await panel.getByRole('button', { name: 'Призначити виконавця' }).click();
    await panel.getByLabel('Прийняти виправлення').fill('Перевірено');
    await panel.getByRole('button', { name: 'Прийняти виправлення' }).click();
    await panel.getByText('Нерівна основа · Прийнято').waitFor();
    await panel.getByText('Кімната · Підготовка основи').waitFor();
    assert.deepEqual(historyRequests, []);
    await panel.getByText('Історія порушення').click();
    await panel.getByText(/Прийнято · Перевірено/).waitFor();
    assert.deepEqual(historyRequests, ['eq.' + defect.id]);
    assert.equal(writes[0].p_project_id, project.id);
    assert.equal(writes[0].p_report_id, report.id);
    assert.equal(writes[1].p_expected_revision, 1);
    assert.equal(writes[2].p_expected_revision, 3);
    assert.equal(writes[2].p_accept, true);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('flooring and facade drafts store distinct inspections linked to the selected report', async () => {
  const browser = await launchBrowser();
  const actor = { id: '10000000-0000-4000-8000-000000000001', aud: 'authenticated' };
  const project = { id: '10000000-0000-4000-8000-000000000002', name: 'Тестовий об’єкт', status: 'active' };
  const zone = { id: '10000000-0000-4000-8000-000000000003', name: 'Секція А' };
  const report = { id: '10000000-0000-4000-8000-000000000004', zone_id: zone.id,
    status: 'submitted', description: 'Робота на секції А', work_date: '2026-12-03' };
  const drafts = [];
  const flow = await openPage(browser, ({ method, pathname, body }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') {
      return { json: { access_token: 'test', refresh_token: 'test', expires_in: 3600, user: actor } };
    }
    if (method === 'GET' && pathname === '/auth/v1/user') return { json: actor };
    if (method === 'POST' && pathname.endsWith('/sbuild_quality_checklists')) {
      drafts.push(body);
      return { json: [] };
    }
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
      if (pathname.endsWith('/sbuild_profiles')) return { json: [{ full_name: 'Виконроб', role: 'foreman', active: true }] };
      if (pathname.endsWith('/sbuild_projects')) return { json: [project] };
      if (pathname.endsWith('/sbuild_zones')) return { json: [zone] };
      if (pathname.endsWith('/sbuild_work_reports')) return { json: [report] };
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
    const analytics = page.locator('#sbuildControlAnalytics');
    await analytics.locator('summary').first().click();
    const form = analytics.locator('#controlQualityForm');
    for (const [specialty, title, requiredCheck] of [
      ['flooring', 'Підлога', /вологість основи/],
      ['facade', 'Фасад', /приховані кріплення/],
    ]) {
      await form.locator('#qualityReport').selectOption(report.id);
      await form.locator('[name=specialty]').selectOption(specialty);
      await form.locator('[name=title]').fill(title);
      await Promise.all([
        page.waitForResponse(response => new URL(response.url()).pathname === '/rest/v1/sbuild_quality_checklists'
          && response.request().method() === 'POST'),
        form.getByRole('button', { name: 'Створити чекліст' }).click(),
      ]);
      const draft = drafts.at(-1);
      assert.equal(draft.specialty, specialty);
      assert.equal(draft.status, 'draft');
      assert.equal(draft.project_id, project.id);
      assert.equal(draft.zone_id, zone.id);
      assert.equal(draft.report_id, report.id);
      assert.ok(draft.items.length >= 5 && draft.items.every(item => item.done === false));
      assert.match(draft.items.map(item => item.text).join(' '), requiredCheck);
    }
    assert.equal(drafts.length, 2);
    assert.notDeepEqual(drafts[0].items, drafts[1].items);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('a late checklist save cannot unlock a duplicate or clear a new draft after switching projects', async () => {
  const browser = await launchBrowser();
  const actor = {id:'10000000-0000-4000-8000-000000000081',aud:'authenticated'};
  const first = {id:'10000000-0000-4000-8000-000000000082',name:'Об’єкт А',status:'active'};
  const second = {id:'10000000-0000-4000-8000-000000000083',name:'Об’єкт Б',status:'active'};
  let release, posted;
  const pending = new Promise(resolve => { release = resolve; });
  const sent = new Promise(resolve => { posted = resolve; });
  const writes = [];
  const flow = await openPage(browser, async ({method,pathname,searchParams,body}) => {
    if (method === 'POST' && pathname === '/auth/v1/token')
      return {json:{access_token:'qa',refresh_token:'qa',expires_in:3600,user:actor}};
    if (method === 'GET' && pathname === '/auth/v1/user') return {json:actor};
    if (method === 'POST' && pathname.endsWith('/sbuild_quality_checklists')) {
      writes.push(body); posted(); await pending; return {status:201,json:[]};
    }
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
      if (pathname.endsWith('/sbuild_profiles')) return {json:[{full_name:'QA',role:'foreman',active:true}]};
      if (pathname.endsWith('/sbuild_projects')) return {json:[first,second]};
      if (pathname.endsWith('/sbuild_zones')) {
        const isSecond=searchParams.get('project_id')==='eq.'+second.id;
        return {json:[{id:isSecond?'zone-b':'zone-a',name:isSecond?'Кімната Б':'Кімната А'}]};
      }
      return {json:[]};
    }
  });
  try {
    const {page}=flow;
    await page.goto(siteOrigin+'/app.html');
    await page.waitForFunction(()=>typeof document.querySelector('#login').onsubmit==='function');
    await page.locator('#email').fill('foreman@example.invalid');
    await page.locator('#password').fill('synthetic');
    await page.locator('#login button').first().click();
    await page.locator('nav [data-tab=reports]').click();
    const analytics=page.locator('#sbuildControlAnalytics');
    await analytics.locator('summary').first().click();
    const project=analytics.locator('#controlProject'), form=analytics.locator('#controlQualityForm');
    const title=form.locator('[name=title]'), button=form.getByRole('button',{name:'Створити чекліст'});
    const zones=form.locator('#qualityZone option');
    await project.selectOption(first.id);
    await zones.filter({hasText:'Кімната А'}).waitFor({state:'attached'});
    await title.fill('Перший огляд');
    await button.click();
    await sent;
    await project.selectOption(second.id);
    await zones.filter({hasText:'Кімната Б'}).waitFor({state:'attached'});
    const secondCanCreate=await button.isEnabled();
    await project.selectOption(first.id);
    await zones.filter({hasText:'Кімната А'}).waitFor({state:'attached'});
    const firstStillBusy=await button.isDisabled();
    await title.fill('Новий незбережений огляд');
    const response=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname.endsWith('/sbuild_quality_checklists'));
    const refreshed=page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname.endsWith('/sbuild_quality_checklists'));
    release();
    await (await response).finished();
    await (await refreshed).finished();
    await page.waitForFunction(()=>!document.querySelector('#controlQualityForm button').disabled);
    assert.equal(await title.inputValue(),'Новий незбережений огляд');
    assert.equal(secondCanCreate,true);
    assert.equal(firstStillBusy,true);
    assert.deepEqual(writes.map(({project_id,title})=>[project_id,title]),[[first.id,'Перший огляд']]);
    flow.assertClean();
  } finally {
    release();
    await flow.context.close();
    await browser.close();
  }
});

test('refresh preserves an unsaved defect link and never silently removes an unavailable report', async () => {
  const browser = await launchBrowser();
  const actor = { id: '10000000-0000-4000-8000-000000000811', aud: 'authenticated' };
  const project = { id: '10000000-0000-4000-8000-000000000812', name: 'Синтетичний об’єкт', status: 'active' };
  const zone = { id: '10000000-0000-4000-8000-000000000813', name: 'Синтетична кімната' };
  const report = { id: '10000000-0000-4000-8000-000000000814', zone_id: zone.id, description: 'Синтетичний звіт' };
  let absent = false, reads = 0;
  const writes = [];
  const flow = await openPage(browser, ({ method, pathname, body, searchParams }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') return {json:{access_token:'test',refresh_token:'test',expires_in:3600,user:actor}};
    if (method === 'GET' && pathname === '/auth/v1/user') return {json:actor};
    if (method === 'POST' && pathname.endsWith('/sbuild_work_assignment_roster')) return {json:[]};
    if (method === 'POST' && pathname.endsWith('/sbuild_open_quality_defect')) {
      writes.push(body);
      return {json:body.p_defect_id};
    }
    if (method !== 'GET' || !pathname.startsWith('/rest/v1/')) return;
    if (pathname.endsWith('/sbuild_profiles')) return {json:[{full_name:'QA',role:'owner',active:true}]};
    if (pathname.endsWith('/sbuild_projects')) return {json:[project]};
    if (pathname.endsWith('/sbuild_zones')) return {json:[zone]};
    if (pathname.endsWith('/sbuild_work_reports') && searchParams.has('status')) {
      reads++;
      return {json:absent ? [] : [report]};
    }
    return {json:[]};
  });
  try {
    const {page} = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill('qa@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('[data-open=finance]').click();
    const panel = page.locator('#qualityDefects');
    await panel.locator(':scope > summary').click();
    await panel.locator('[name=zone]').selectOption(zone.id);
    const picker = panel.locator('[name=report]');
    await picker.selectOption(report.id);
    await panel.locator('[name=title]').fill('Незбережений дефект');
    await panel.locator('[name=description]').fill('Лише синтетичні дані');
    const refresh = async () => Promise.all([
      page.waitForResponse(res => res.url().includes('sbuild_work_reports?') && res.url().includes('status=neq.')),
      panel.locator('[data-defect-refresh]').click()
    ]);
    await refresh();
    await page.waitForFunction(() => document.querySelector('#qualityDefects [data-open-defect] button').disabled === false);
    assert.equal(await picker.inputValue(), report.id);
    assert.equal(await panel.locator('[name=title]').inputValue(), 'Незбережений дефект');
    absent = true;
    await refresh();
    const submit = panel.getByRole('button', {name:'Зареєструвати дефект'});
    await page.waitForFunction(() => document.querySelector('#qualityDefects [name=report]').value === '__unavailable_report__');
    assert.equal(await submit.isDisabled(),true);
    assert.deepEqual(writes,[]);
    await picker.selectOption("");
    assert.equal(await submit.isDisabled(),false);
    assert.equal(reads,3);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});
