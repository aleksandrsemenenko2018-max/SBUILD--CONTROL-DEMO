const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('filters active and completed project cards without changing the available project scope', async () => {
  const browser = await launchBrowser();
  const owner = { id: '10000000-0000-4000-8000-000000000881', aud: 'authenticated' };
  const projects = [
    { id: '10000000-0000-4000-8000-000000000882', name: 'Новий будинок', address: 'Вулиця Шевченка 12', status: 'active' },
    { id: '10000000-0000-4000-8000-000000000883', name: 'Здана квартира', status: 'completed' },
    { id: '10000000-0000-4000-8000-000000000884', name: 'Старий об’єкт', status: 'archived' }
  ];
  try {
    const flow = await openPage(browser, ({ method, pathname, body }) => {
      if (method === 'POST' && pathname === '/auth/v1/token') return { json: {
        user: owner, access_token: 'mock-access', refresh_token: 'mock-refresh', token_type: 'bearer', expires_in: 3600
      } };
      if (method === 'POST' && pathname.endsWith('/sbuild_change_project_status')) {
        assert.deepEqual(body, { p_project_id: projects[0].id, p_expected: 'active', p_next: 'completed' });
        projects[0].status = 'completed';
        return { json: 'completed' };
      }
      if (method === 'GET' && pathname === '/auth/v1/user') return { json: owner };
      if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
        if (pathname.endsWith('/sbuild_profiles')) return { json: [{ role: 'owner', active: true, full_name: 'QA Owner' }] };
        if (pathname.endsWith('/sbuild_projects')) return { json: projects };
        return { json: [] };
      }
    });
    try {
      const { page } = flow;
      await page.goto(siteOrigin + '/app.html');
      await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
      await page.locator('#email').fill('project-status@example.invalid');
      await page.locator('#password').fill('mock-password');
      await page.locator('#login button').first().click();
      await page.locator('nav [data-tab="projects"]').click();
      const list = page.locator('#projectList');
      await list.getByText('Здана квартира').waitFor();
      assert.equal(await list.locator('article:visible').count(), 3);
      const filter = page.locator('#projectStatusFilter');
      await filter.selectOption('completed');
      await list.getByText('Завершений', { exact: true }).waitFor();
      assert.equal(await list.locator('article:visible .sbuild-project-title').innerText(), 'Здана квартира');
      await filter.selectOption('active');
      assert.equal(await list.locator('article:visible .sbuild-project-title').innerText(), 'Новий будинок');
      await filter.selectOption('');
      assert.equal(await list.locator('article:visible').count(), 3);

      const search = page.getByLabel('Пошук об’єктів');
      await search.fill('ШЕВЧЕНКА будинок');
      assert.equal(await list.locator('article:visible .sbuild-project-title').innerText(), 'Новий будинок');
      await filter.selectOption('completed');
      assert.equal(await list.locator('article:visible').count(), 0);
      await page.getByText('Немає об’єктів за вибраними умовами.').waitFor();
      await filter.selectOption('');
      await search.fill("об'єкт");
      assert.equal(await list.locator('article:visible .sbuild-project-title').innerText(), 'Старий об’єкт');
      await search.fill('');
      const sort = page.getByLabel('Сортування об’єктів');
      await sort.selectOption('az');
      assert.deepEqual(await list.locator('article:visible .sbuild-project-title').allTextContents(),
        ['Здана квартира', 'Новий будинок', 'Старий об’єкт']);
      await sort.selectOption('za');
      assert.deepEqual(await list.locator('article:visible .sbuild-project-title').allTextContents(),
        ['Старий об’єкт', 'Новий будинок', 'Здана квартира']);
      await sort.selectOption('');

      const first = list.locator('article').filter({ hasText: 'Новий будинок' });
      page.once('dialog', dialog => dialog.accept());
      await first.getByRole('button', { name: 'Позначити завершеним' }).click();
      await first.getByText('Завершений', { exact: true }).waitFor();
      await filter.selectOption('active');
      assert.equal(await list.locator('article:visible').count(), 0);
      await filter.selectOption('completed');
      assert.equal(await list.locator('article:visible').count(), 2);
      await page.locator('nav [data-tab="reports"]').click();
      await page.getByText('＋ Новий звіт', { exact: true }).click();
      const ids = await page.locator('#reportProject option[data-project]').evaluateAll(options => options.map(option => option.value));
      assert.deepEqual(ids, projects.map(project => project.id));
      assert.equal(flow.seen.filter(request => request.method === 'PATCH' || request.method === 'PUT').length, 0);
      flow.assertClean();
    } finally {
      await flow.context.close();
    }
  } finally {
    await browser.close();
  }
});

test('a confirmed project status survives a failed refresh without offering another write', async () => {
  const browser=await launchBrowser();
  const flow=await openPage(browser,()=>{throw Error('No real server request expected');});
  try {
    const {page}=flow;
    await page.route(siteOrigin+'/qa-project-status-refresh.html',route=>route.fulfill({
      contentType:'text/html; charset=utf-8',body:'<!doctype html><article></article>'
    }));
    await page.goto(siteOrigin+'/qa-project-status-refresh.html');
    await page.evaluate(async()=>{
      const {mountProjectLifecycle}=await import('/modules/project-lifecycle.js');
      const card=document.querySelector('article');
      globalThis.calls=[];
      mountProjectLifecycle(card,{id:'synthetic-project',status:'active'},{
        isCurrent:()=>true,
        change:async args=>{calls.push(['write',args]);},
        refresh:async()=>{
          calls.push(['read']);
          if (calls.filter(([kind])=>kind==='read').length===1) throw Error('Temporary read failure');
          card.replaceChildren('Завершений');
        }
      });
    });
    const complete=page.getByRole('button',{name:'Позначити завершеним'});
    page.once('dialog',dialog=>dialog.accept());
    await complete.click();
    await page.waitForFunction(()=>globalThis.calls.length===2);
    await page.waitForFunction(()=>document.querySelector('[role=status]').textContent.length>0);
    assert.match(await page.getByRole('status').innerText(),/Стан об’єкта змінено/);
    assert.equal(await complete.isDisabled(),true);
    await page.getByRole('button',{name:'Оновити список об’єктів'}).click();
    await page.getByText('Завершений',{exact:true}).waitFor();
    assert.deepEqual(await page.evaluate(()=>globalThis.calls),[
      ['write',{p_project_id:'synthetic-project',p_expected:'active',p_next:'completed'}],['read'],['read'],
    ]);
    flow.assertClean();
  } finally { await flow.context.close(); await browser.close(); }
});
