const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('worker can retry an urgent service request after switching service projects', async () => {
  const browser = await launchBrowser();
  const worker = { id: '00000000-0000-4000-8000-000000000811', aud: 'authenticated' };
  const siteA = { id: '00000000-0000-4000-8000-000000000812', name: 'Сервіс А', status: 'completed' };
  const siteB = { id: '00000000-0000-4000-8000-000000000813', name: 'Сервіс Б', status: 'completed' };
  const nonservice = { id: '00000000-0000-4000-8000-000000000814', name: 'Без сервісу', status: 'active' };
  const calls = [];
  const issues = new Map();
  let release;
  const waitForRelease = new Promise(resolve => { release = resolve; });
  const flow = await openPage(browser, async ({ method, pathname, body }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') return { json: {
      user: worker, access_token: 'synthetic', refresh_token: 'synthetic', expires_in: 3600,
    } };
    if (method === 'GET' && pathname === '/auth/v1/user') return { json: worker };
    if (method === 'POST' && pathname.endsWith('/sbuild_submit_urgent_service_request')) {
      calls.push(body);
      issues.set(body.p_request_id, body);
      if (calls.length === 1) {
        await waitForRelease;
        return { abort: 'failed' };
      }
      return { json: body.p_request_id };
    }
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
      if (pathname.endsWith('/sbuild_profiles')) return { json: [{ role: 'worker', active: true, full_name: 'QA Worker' }] };
      if (pathname.endsWith('/sbuild_projects')) return { json: [siteA, siteB, nonservice] };
      if (pathname.endsWith('/sbuild_service_projects')) return { json: [siteA, siteB].map(site => ({ project_id: site.id })) };
      return { json: [] };
    }
  });
  try {
    const { page } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill('service-worker@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('nav button[data-tab="reports"]').click();
    const cabinet = page.locator('#sbuildServiceVisits');
    await cabinet.locator(':scope > summary').click();
    const project = cabinet.getByLabel('Сервісний об’єкт');
    const urgent = cabinet.locator('#sbuildUrgentServiceRequest');
    const title = urgent.getByLabel('Назва термінового звернення');
    const description = urgent.getByLabel('Опис проблеми');
    const submit = urgent.getByRole('button', { name: 'Надіслати термінове звернення' });
    const status = urgent.getByRole('status');
    await project.selectOption(siteA.id);
    await title.fill('Тече з’єднання');
    await description.fill('Перекрито воду. Потрібна термінова перевірка.');
    await submit.click();
    await status.getByText('Надсилання термінового звернення…').waitFor();

    await project.selectOption(siteB.id);
    await title.fill('Чернетка для другого об’єкта');
    release();
    await project.selectOption(siteA.id);
    await status.getByText(/Не вдалося підтвердити звернення/).waitFor();
    assert.equal(await title.inputValue(), 'Тече з’єднання');
    assert.equal(await description.inputValue(), 'Перекрито воду. Потрібна термінова перевірка.');
    await page.evaluate(() => {
      document.addEventListener('sbuild:urgent-service-requested', event => { window.receivedUrgent = event.detail; }, { once: true });
    });
    await submit.click();
    await status.getByText(/Термінове звернення прийнято/).waitFor();
    assert.equal(issues.size, 1);
    assert.deepEqual(calls[0], calls[1]);
    assert.deepEqual(await page.evaluate(() => window.receivedUrgent), { projectId: siteA.id, issueId: calls[0].p_request_id });

    await project.selectOption(siteB.id);
    await title.waitFor();
    assert.equal(await title.inputValue(), 'Чернетка для другого об’єкта');
    await cabinet.getByLabel('Категорія об’єктів').selectOption('all');
    await project.selectOption(nonservice.id);
    await urgent.waitFor({ state: 'hidden' });
    assert.equal(calls.length, 2);
    flow.assertClean();
  } finally {
    release();
    await flow.context.close();
    await browser.close();
  }
});

test('a confirmed service request refreshes its open operations list even after the service form switches projects',async()=>{
  const browser=await launchBrowser();
  const worker={id:'00000000-0000-4000-8000-000000000811',aud:'authenticated'};
  const siteA={id:'00000000-0000-4000-8000-000000000812',name:'Синтетичний сервіс А',status:'completed'};
  const siteB={id:'00000000-0000-4000-8000-000000000813',name:'Синтетичний сервіс Б',status:'completed'};
  const calls=[],reads=[];
  let release,started,issue;
  const hold=new Promise(resolve=>{release=resolve;});
  const sent=new Promise(resolve=>{started=resolve;});
  const flow=await openPage(browser,async({method,pathname,body,searchParams})=>{
    if(method==='POST'&&pathname==='/auth/v1/token')return {json:{
      user:worker,access_token:'synthetic',refresh_token:'synthetic',expires_in:3600,token_type:'bearer',
    }};
    if(method==='GET'&&pathname==='/auth/v1/user')return {json:worker};
    if(method==='POST'&&pathname.endsWith('/sbuild_submit_urgent_service_request')){
      calls.push(body);
      started();
      await hold;
      issue={id:body.p_request_id,title:body.p_title,description:body.p_description,category:'service',
        priority:'urgent',status:'open',reported_by:worker.id,created_at:'2026-12-15T12:00:00Z'};
      return {json:body.p_request_id};
    }
    if(method==='GET'&&pathname.startsWith('/rest/v1/')){
      if(pathname.endsWith('/sbuild_profiles'))return {json:[{role:'worker',active:true,full_name:'QA Worker'}]};
      if(pathname.endsWith('/sbuild_projects'))return {json:[siteA,siteB]};
      if(pathname.endsWith('/sbuild_service_projects'))return {json:[siteA,siteB].map(site=>({project_id:site.id}))};
      if(pathname.endsWith('/sbuild_issues')){
        const project=searchParams.get('project_id');
        reads.push(project);
        return {json:issue&&project==='eq.'+siteA.id?[issue]:[]};
      }
      return {json:[]};
    }
  });
  try{
    const {page}=flow;
    await page.goto(siteOrigin+'/app.html');
    await page.waitForFunction(()=>typeof document.querySelector('#login').onsubmit==='function');
    await page.locator('#email').fill('service-worker@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('nav button[data-tab="reports"]').click();
    const cabinet=page.locator('#sbuildServiceVisits');
    await cabinet.locator(':scope > summary').click();
    const operations=page.locator('#sbuildOperations');
    await operations.locator(':scope > summary').click();
    await operations.locator('#opsProject').selectOption(siteA.id);
    await operations.locator('#opsIssueForm button').waitFor({state:'attached'});
    const serviceProject=cabinet.getByLabel('Сервісний об’єкт');
    const urgent=cabinet.locator('#sbuildUrgentServiceRequest');
    const title=urgent.getByLabel('Назва термінового звернення');
    const description=urgent.getByLabel('Опис проблеми');
    await serviceProject.selectOption(siteA.id);
    await title.fill('Підтверджене звернення A');
    await description.fill('Синтетичний опис A');
    await urgent.getByRole('button',{name:'Надіслати термінове звернення'}).click();
    await sent;
    await serviceProject.selectOption(siteB.id);
    await title.fill('Чернетка сервісу B');
    await description.fill('Синтетичний опис B');
    release();
    const issueRow=operations.locator('#opsIssues').getByText(/Підтверджене звернення A/);
    await issueRow.waitFor({timeout:2000});
    assert.equal(await operations.locator('#opsProject').inputValue(),siteA.id);
    assert.equal(await serviceProject.inputValue(),siteB.id);
    assert.equal(await title.inputValue(),'Чернетка сервісу B');
    assert.equal(await description.inputValue(),'Синтетичний опис B');
    assert.equal(await urgent.getByRole('status').textContent(),'');
    assert.equal(reads.at(-1),'eq.'+siteA.id);
    assert.equal(calls.length,1);
    assert.equal(calls[0].p_project_id,siteA.id);
    flow.assertClean();
  }finally{release();await flow.context.close();await browser.close();}
});
