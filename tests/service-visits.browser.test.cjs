const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

const ownerId = '00000000-0000-4000-8000-000000000810';
const workerId = '00000000-0000-4000-8000-000000000811';
const completed = { id: '00000000-0000-4000-8000-000000000812', name: 'Завершений об’єкт', status: 'completed' };
const construction = { id: '00000000-0000-4000-8000-000000000813', name: 'Будівельний об’єкт', status: 'active' };

test('owner marks a completed site for service and retries a one-off visit without a duplicate', async () => {
  const browser = await launchBrowser();
  const ids = new Set();
  const visits = new Map();
  let enabled;
  let loseResponse = true;
  try {
    const flow = await openPage(browser, ({ method, pathname, searchParams, body }) => {
      const endpoint = pathname.split('/').at(-1);
      const user = { id: ownerId, aud: 'authenticated', email: 'service@example.invalid' };
      if (endpoint === 'token') return { json: {
        user, access_token: 'service-token', refresh_token: 'service-refresh', token_type: 'bearer', expires_in: 3600
      } };
      if (endpoint === 'user') return { json: user };
      if (endpoint === 'sbuild_profiles') return { json: [{ user_id: ownerId, role: 'owner', active: true }] };
      if (endpoint === 'sbuild_projects') return { json: [completed, construction] };
      if (endpoint === 'sbuild_project_currency') return { json: [{ currency: 'PLN', revision: 2 }] };
      if (endpoint === 'sbuild_service_projects') return { json: enabled ? [{ project_id: enabled }] : [] };
      if (endpoint === 'sbuild_service_visits') return { json: Array.from(visits.values())
        .filter(row => searchParams.get('project_id') === 'eq.' + row.project_id) };
      if (endpoint === 'sbuild_work_assignment_roster') return { json: [{ user_id: workerId, full_name: 'Тестовий майстер' }] };
      if (endpoint === 'sbuild_enable_service_project') {
        assert.equal(body.p_project_id, completed.id);
        enabled = body.p_project_id;
        return { json: enabled };
      }
      if (endpoint === 'sbuild_schedule_service_visit') {
        assert.equal(body.p_project_id, completed.id);
        assert.equal(body.p_specialist_id, workerId);
        ids.add(body.p_visit_id);
        visits.set(body.p_visit_id, {
          id: body.p_visit_id, project_id: completed.id, specialist_id: workerId,
          title: body.p_title, scheduled_on: body.p_scheduled_on, status: 'scheduled'
        });
        if (loseResponse) {
          loseResponse = false;
          return { status: 503, json: { message: 'Synthetic lost acknowledgement' } };
        }
        return { json: body.p_visit_id };
      }
      if (endpoint === 'sbuild_close_service_visit') {
        const visit = visits.get(body.p_visit_id);
        assert.ok(visit);
        visit.status = body.p_status;
        return { json: body.p_visit_id };
      }
      if (method === 'GET' && pathname.startsWith('/rest/v1/')) return { json: [] };
    });
    try {
      const { page } = flow;
      await page.goto(siteOrigin + '/app.html');
      await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
      await page.locator('#email').fill('service@example.invalid');
      await page.locator('#password').fill('mock-password');
      await page.locator('#login button').first().click();
      await page.locator('nav button[data-tab="reports"]').click();
      const panel = page.locator('#sbuildServiceVisits');
      await panel.locator(':scope > summary').click();
      await panel.getByText('Немає доступних сервісних об’єктів.').waitFor();
      await panel.getByLabel('Категорія об’єктів').selectOption('all');
      await panel.getByLabel('Сервісний об’єкт').selectOption(completed.id);
      await panel.getByRole('button', { name: 'Увімкнути сервісне обслуговування' }).click();
      await panel.getByLabel('Категорія об’єктів').selectOption('service');
      await panel.getByLabel('Дата виїзду').waitFor();
      assert.deepEqual(await panel.getByLabel('Сервісний об’єкт').locator('option').allTextContents(), ['Завершений об’єкт · Сервіс']);
      await panel.getByLabel('Причина виїзду').fill('Перевірка опалення');
      await panel.getByLabel('Спеціаліст').selectOption(workerId);
      await panel.getByLabel('Дата виїзду').fill('2026-12-22');
      await panel.getByRole('button', { name: 'Запланувати виїзд' }).click();
      await panel.getByText('Не вдалося зберегти сервісну операцію.', { exact: false }).waitFor();
      await panel.getByRole('button', { name: 'Запланувати виїзд' }).click();
      await panel.getByText(/Перевірка опалення.*Тестовий майстер.*Заплановано/).waitFor();
      assert.equal(ids.size, 1);
      assert.equal(visits.size, 1);
      await panel.getByRole('button', { name: 'Позначити виконаним' }).click();
      await panel.getByText(/Перевірка опалення.*Виконано/).waitFor();
      assert.equal(await panel.getByRole('button', { name: 'Позначити виконаним' }).count(), 0);
      assert.equal(completed.status, 'completed');
      const rates = panel.locator('[data-service-visit-rates]');
      await rates.locator('summary').click();
      await rates.getByLabel('Виїзд для кошторису').selectOption({ label: '2026-12-22 · Перевірка опалення' });
      await rates.getByText('Для цього виїзду кошторисів ще немає.').waitFor();
      const currency = rates.getByLabel('Валюта тарифу');
      assert.equal(await currency.inputValue(), 'PLN');
      const guide = rates.locator('[data-service-uah-guide]');
      assert.equal(await guide.isVisible(), false);
      await currency.selectOption('UAH');
      await rates.getByText(/250–300 грн.*400–500 грн/).waitFor();
      assert.equal(await rates.getByLabel('Сума працівнику', {exact:true}).inputValue(), '');
      assert.equal(await rates.getByLabel('Сума клієнту', {exact:true}).inputValue(), '');
      await currency.selectOption('PLN');
      await guide.waitFor({ state: 'hidden' });
      const night = panel.locator('[data-service-night-intervals]');
      await night.locator('summary').click();
      await night.getByLabel('Виїзд для нічних робіт').selectOption({ label: '2026-12-22 · Перевірка опалення' });
      await night.getByRole('button', { name: 'Записати нічний інтервал' }).waitFor();
      flow.assertClean();
    } finally {
      await flow.context.close();
    }
  } finally {
    await browser.close();
  }
});

test('reopening the service board restores only a specialist still confirmed in the same roster',async()=>{
  const browser=await launchBrowser();
  let roster=[{user_id:workerId,full_name:'Тестовий майстер'}], rosterReads=0;
  const flow=await openPage(browser,({method,pathname})=>{
    const endpoint=pathname.split('/').at(-1);
    const user={id:ownerId,aud:'authenticated',email:'service@example.invalid'};
    if(endpoint==='token')return {json:{user,access_token:'qa-access',refresh_token:'qa-refresh',expires_in:3600}};
    if(endpoint==='user')return {json:user};
    if(endpoint==='sbuild_profiles')return {json:[{user_id:ownerId,role:'owner',active:true}]};
    if(endpoint==='sbuild_projects')return {json:[completed]};
    if(endpoint==='sbuild_service_projects')return {json:[{project_id:completed.id}]};
    if(endpoint==='sbuild_work_assignment_roster'){rosterReads++;return {json:roster};}
    if(method==='GET'&&pathname.startsWith('/rest/v1/'))return {json:[]};
  });
  try {
    const {page}=flow;
    await page.goto(siteOrigin+'/app.html');
    await page.waitForFunction(()=>typeof document.querySelector('#login').onsubmit==='function');
    await page.locator('#email').fill('service@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('nav [data-tab=reports]').click();
    const panel=page.locator('#sbuildServiceVisits'), header=panel.locator(':scope > summary');
    const specialist=panel.getByLabel('Спеціаліст'), title=panel.getByLabel('Причина виїзду'), date=panel.getByLabel('Дата виїзду');
    await header.click();
    await specialist.selectOption(workerId);
    await title.fill('Незбережене обслуговування');
    await date.fill('2026-12-22');
    const refresh=async()=>{
      await header.click();
      const read=page.waitForResponse(r=>r.url().endsWith('/sbuild_work_assignment_roster'));
      await header.click();
      await read;
      await specialist.waitFor({state:'visible'});
    };
    await refresh();
    assert.equal(await specialist.inputValue(),workerId);
    assert.equal(await title.inputValue(),'Незбережене обслуговування');
    assert.equal(await date.inputValue(),'2026-12-22');
    roster=[];
    await refresh();
    assert.equal(await specialist.inputValue(),'');
    assert.equal(await title.inputValue(),'Незбережене обслуговування');
    assert.equal(await date.inputValue(),'2026-12-22');
    assert.equal(rosterReads,3);
    assert.equal(flow.seen.filter(r=>r.pathname.endsWith('/sbuild_schedule_service_visit')).length,0);
    flow.assertClean();
  } finally {await flow.context.close();await browser.close();}
});

test('scheduling keeps the visit draft and operation id until the exact UUID is confirmed', async () => {
  const browser=await launchBrowser();
  const attempts=[];
  let saved;
  const flow=await openPage(browser,({method,pathname,body})=>{
    const endpoint=pathname.split('/').at(-1);
    const user={id:ownerId,aud:'authenticated',email:'service@example.invalid'};
    if(endpoint==='token')return {json:{user,access_token:'qa-access',refresh_token:'qa-refresh',expires_in:3600}};
    if(endpoint==='user')return {json:user};
    if(endpoint==='sbuild_profiles')return {json:[{user_id:ownerId,role:'owner',active:true}]};
    if(endpoint==='sbuild_projects')return {json:[completed]};
    if(endpoint==='sbuild_service_projects')return {json:[{project_id:completed.id}]};
    if(endpoint==='sbuild_work_assignment_roster')return {json:[{user_id:workerId,full_name:'Тестовий майстер'}]};
    if(endpoint==='sbuild_service_visits')return {json:saved?[saved]:[]};
    if(endpoint==='sbuild_schedule_service_visit'){
      attempts.push(body);
      if(attempts.length===1)return {json:null};
      saved={id:body.p_visit_id,title:body.p_title,scheduled_on:body.p_scheduled_on,specialist_id:body.p_specialist_id,status:'scheduled'};
      return {json:body.p_visit_id};
    }
    if(method==='GET'&&pathname.startsWith('/rest/v1/'))return {json:[]};
  });
  try {
    const {page}=flow;
    await page.goto(siteOrigin+'/app.html');
    await page.waitForFunction(()=>typeof document.querySelector('#login').onsubmit==='function');
    await page.locator('#email').fill('service@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('nav [data-tab=reports]').click();
    const panel=page.locator('#sbuildServiceVisits');
    await panel.locator(':scope > summary').click();
    await panel.getByLabel('Спеціаліст').selectOption(workerId);
    const reason=panel.getByLabel('Причина виїзду');
    await reason.fill('Огляд після ремонту');
    await panel.getByLabel('Дата виїзду').fill('2026-12-22');
    const submit=panel.getByRole('button',{name:'Запланувати виїзд'});
    await submit.click();
    await panel.getByText('Не вдалося зберегти сервісну операцію.',{exact:false}).waitFor({timeout:2500});
    assert.equal(await reason.inputValue(),'Огляд після ремонту');
    assert.equal(saved,undefined);
    await submit.click();
    await panel.getByText(/Огляд після ремонту.*Заплановано/).waitFor();
    assert.equal(attempts.length,2);
    assert.deepEqual(attempts[0],attempts[1]);
    assert.equal(await reason.inputValue(),'');
    flow.assertClean();
  } finally { await flow.context.close(); await browser.close(); }
});

test('while completing a service visit, cancellation cannot race it, including after a list refresh', async()=>{
  const browser=await launchBrowser();
  const attempts=[];
  const visits=[{id:'visit-a',title:'Огляд A',scheduled_on:'2026-12-22',status:'scheduled'},
    {id:'visit-b',title:'Огляд B',scheduled_on:'2026-12-22',status:'scheduled'}];
  let finishA;
  const closeA=new Promise(resolve=>{finishA=resolve;});
  const flow=await openPage(browser,async({method,pathname,body})=>{
    const endpoint=pathname.split('/').at(-1);
    const user={id:ownerId,aud:'authenticated',email:'service@example.invalid'};
    if(endpoint==='token')return {json:{user,access_token:'qa-access',refresh_token:'qa-refresh',expires_in:3600}};
    if(endpoint==='user')return {json:user};
    if(endpoint==='sbuild_profiles')return {json:[{user_id:ownerId,role:'owner',active:true}]};
    if(endpoint==='sbuild_projects')return {json:[completed]};
    if(endpoint==='sbuild_service_projects')return {json:[{project_id:completed.id}]};
    if(endpoint==='sbuild_work_assignment_roster')return {json:[]};
    if(endpoint==='sbuild_service_visits')return {json:visits.map(visit=>({...visit}))};
    if(endpoint==='sbuild_close_service_visit'){
      attempts.push(body);
      if(body.p_visit_id==='visit-a'){
        if(body.p_status==='completed')await closeA;
        else return {status:409,json:{message:'Synthetic conflicting transition'}};
      }
      const visit=visits.find(row=>row.id===body.p_visit_id);
      visit.status=body.p_status;
      return {json:visit.id};
    }
    if(method==='GET'&&pathname.startsWith('/rest/v1/'))return {json:[]};
  });
  try {
    const {page}=flow;
    await page.goto(siteOrigin+'/app.html');
    await page.waitForFunction(()=>typeof document.querySelector('#login').onsubmit==='function');
    await page.locator('#email').fill('service@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('nav [data-tab=reports]').click();
    const panel=page.locator('#sbuildServiceVisits');
    await panel.locator(':scope > summary').click();
    const a=panel.locator('article').filter({hasText:'Огляд A'});
    const b=panel.locator('article').filter({hasText:'Огляд B'});
    const cancel=a.getByRole('button',{name:'Скасувати виїзд'});
    await a.getByRole('button',{name:'Позначити виконаним'}).click();
    assert.equal(await cancel.isDisabled(),true);
    await cancel.evaluate(button=>button.click());
    assert.equal(await cancel.isDisabled(),true);
    await b.getByRole('button',{name:'Позначити виконаним'}).click();
    await b.getByText(/Виконано/).waitFor();
    await cancel.evaluate(button=>button.click());
    assert.equal(await cancel.isDisabled(),true);
    assert.deepEqual(attempts,[{p_visit_id:'visit-a',p_status:'completed'},{p_visit_id:'visit-b',p_status:'completed'}]);
    assert.equal(typeof finishA,'function');
    finishA();
    await a.getByText(/Виконано/).waitFor();
    assert.equal(await cancel.count(),0);
    flow.assertClean();
  } finally {finishA?.();await flow.context.close();await browser.close();}
});
