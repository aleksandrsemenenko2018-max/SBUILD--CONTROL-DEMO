const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('keeps problem lists and their mutations scoped to the selected project', async () => {
  const browser = await launchBrowser();
  const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated' };
  const projects = [
    { id: '00000000-0000-4000-8000-000000000010', name: 'Об’єкт А', status: 'active' },
    { id: '00000000-0000-4000-8000-000000000020', name: 'Об’єкт Б', status: 'active' }
  ];
  const member = { user_id: '00000000-0000-4000-8000-000000000002', full_name: 'Учасник Б' };
  const issues = new Map(projects.map((project, index) => [project.id, [{
    id: '00000000-0000-4000-8000-00000000003' + index, title: index ? 'Питання Б' : 'Питання А',
    status: 'open', priority: 'normal'
  }]]));
  let holdA = false;
  let releaseA;
  let startedA;
  let finishedA;
  const started = new Promise(resolve => { startedA = resolve; });
  const finished = new Promise(resolve => { finishedA = resolve; });
  const delayed = new Promise(resolve => { releaseA = resolve; });
  const mutations = [];
  const flow = await openPage(browser, async ({ method, pathname, body, searchParams }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') {
      return { json: { access_token: 'mock-access', refresh_token: 'mock-refresh', expires_in: 3600, user } };
    }
    if (pathname === '/auth/v1/user') return { json: user };
    if (pathname.endsWith('/sbuild_issues')) {
      const project = searchParams.get('project_id')?.slice(3);
      if (method === 'GET') {
        if (holdA && project === projects[0].id) {
          startedA();
          await delayed;
          finishedA();
        }
        return { json: issues.get(project) ?? [] };
      }
      if (method === 'POST') {
        mutations.push({ method, body });
        issues.get(body.project_id).push({ ...body, id: '00000000-0000-4000-8000-000000000032' });
        return { status: 201, json: {} };
      }
      if (method === 'PATCH') {
        const id = searchParams.get('id')?.slice(3);
        mutations.push({ method, project, id, body });
        Object.assign(issues.get(project).find(row => row.id === id), body);
        return { status: 204 };
      }
    }
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
      if (pathname.endsWith('/sbuild_profiles')) return { json: searchParams.has('user_id') &&
        searchParams.get('user_id').startsWith('in.') ? [member] : [{ full_name: 'QA', role: 'owner', active: true }] };
      if (pathname.endsWith('/sbuild_projects')) return { json: projects };
      if (pathname.endsWith('/sbuild_project_members') && searchParams.get('project_id') === 'eq.' + projects[1].id) {
        return { json: [{ user_id: member.user_id }] };
      }
      return { json: [] };
    }
  });

  try {
    const { page } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill('issues@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('nav button[data-tab="reports"]').first().click();
    await page.locator('#sbuildOperations > summary').click();
    const list = page.locator('#opsIssues');
    await list.getByText('Питання А', { exact: false }).waitFor();
    holdA = true;
    await page.locator('#opsReload').click();
    await started;
    assert.equal(await page.locator('#opsIssueForm button').isDisabled(), true);
    await page.locator('#opsProject').selectOption(projects[1].id);
    await list.getByText('Питання Б', { exact: false }).waitFor();
    releaseA();
    await finished;
    const form = page.locator('#opsIssueForm');
    await form.locator('[name="title"]').fill('Нове питання Б');
    await form.locator('[name="description"]').fill('Синтетичний опис');
    await form.locator('button').click();
    const newIssue = list.locator('.item').filter({ hasText: 'Нове питання Б' });
    await newIssue.waitFor();
    await newIssue.getByRole('combobox',{name:'Відповідальний'}).selectOption(member.user_id);
    await newIssue.getByRole('combobox',{name:'Стан'}).selectOption('assigned');
    await newIssue.getByRole('button', { name: 'Оновити' }).click();
    await newIssue.getByText(/Призначено · Учасник Б/).waitFor();
    assert.equal(await list.getByText('Питання А', { exact: false }).count(), 0);
    assert.deepEqual(mutations, [
      { method: 'POST', body: { project_id: projects[1].id, title: 'Нове питання Б',
        description: 'Синтетичний опис', category: 'problem', priority: 'normal', reported_by: user.id, status: 'open' } },
      { method: 'PATCH', project: projects[1].id, id: '00000000-0000-4000-8000-000000000032',
        body: { assigned_to: member.user_id, status: 'assigned' } }
    ]);
    flow.assertClean();
  } finally {
    releaseA();
    await browser.close();
  }
});
