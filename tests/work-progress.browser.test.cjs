const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('shows plan completion by operation and project unit and clears the old project progress', async () => {
  const browser = await launchBrowser();
  const actor = { id: '10000000-0000-4000-8000-000000000671', aud: 'authenticated' };
  const first = { id: '10000000-0000-4000-8000-000000000672', name: 'Об’єкт А' };
  const second = { id: '10000000-0000-4000-8000-000000000673', name: 'Об’єкт Б' };
  const example = [
    { description: 'Штукатурка', planned_quantity: '100', approved_quantity: '92', unit: 'м²' },
    { description: 'Фарбування', planned_quantity: '20', approved_quantity: '10', unit: 'м²' },
    { description: 'Монтаж', planned_quantity: '5', approved_quantity: '2', unit: 'шт' },
    { description: 'Фактичні роботи без плану', planned_quantity: 0, approved_quantity: 15, unit: 'м²' }
  ];
  let releaseSecond;
  const secondRequest = new Promise(resolve => { releaseSecond = resolve; });
  try {
    const flow = await openPage(browser, async ({ method, pathname, searchParams }) => {
      if (method === 'POST' && pathname === '/auth/v1/token') return { json: {
        user: actor, access_token: 'mock-access', refresh_token: 'mock-refresh', token_type: 'bearer', expires_in: 3600
      } };
      if (method === 'GET' && pathname === '/auth/v1/user') return { json: actor };
      if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
        if (pathname.endsWith('/sbuild_profiles')) return { json: [{ role: 'owner', full_name: 'QA', active: true }] };
        if (pathname.endsWith('/sbuild_projects')) return { json: [first, second] };
        if (pathname.endsWith('/sbuild_estimate_work_progress')) {
          if (searchParams.get('project_id') === 'eq.' + first.id) return { json: example };
          assert.equal(searchParams.get('project_id'), 'eq.' + second.id);
          await secondRequest;
          return { json: [] };
        }
        return { json: [] };
      }
    });
    try {
      const { page } = flow;
      await page.goto(siteOrigin + '/app.html');
      await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
      await page.locator('#email').fill('progress@example.invalid');
      await page.locator('#password').fill('mock-password');
      await page.locator('#login button').first().click();
      await page.locator('nav button[data-tab="reports"]').click();
      await page.locator('#sbuildControlAnalytics > summary').click();
      const work = page.locator('#controlWork');
      await work.getByText(/Штукатурка.*92\s*%/).waitFor();
      await work.getByText(/Разом \(м²\).*102\/120.*85\s*%/).waitFor();
      await work.getByText(/Разом \(шт\).*2\/5.*40\s*%/).waitFor();
      await work.getByText(/Фактичні роботи без плану.*15 м².*Без планового обсягу/).waitFor();
      await page.locator('#controlProject').selectOption(second.id);
      assert.equal(await work.getByText(/Штукатурка|Разом/).count(), 0);
      releaseSecond();
      await work.getByText(/Кошторисні позиції відсутні/).waitFor();
      flow.assertClean();
    } finally {
      releaseSecond();
      await flow.context.close();
    }
  } finally {
    await browser.close();
  }
});

test('a missing approved volume does not present the remaining rows as a complete unit total',async()=>{
  const browser=await launchBrowser();
  const flow=await openPage(browser,()=>{throw Error('No backend request expected');});
  try {
    const {page}=flow;
    const url=siteOrigin+'/qa-work-progress.html';
    await page.route(url,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><main></main>'}));
    await page.goto(url);
    await page.evaluate(async()=>{
      const {renderWorkProgress}=await import('/modules/work-progress.js');
      renderWorkProgress(document.querySelector('main'),[
        {description:'Штукатурка',planned_quantity:10,approved_quantity:10,unit:'м²'},
        {description:'Фарбування',planned_quantity:90,approved_quantity:null,unit:'м²'},
        {description:'Монтаж',planned_quantity:4,approved_quantity:2,unit:'шт'},
      ]);
    });
    const text=await page.locator('main').innerText();
    assert.match(text,/Разом \(м²\) · Підсумок недоступний/);
    assert.doesNotMatch(text,/Разом \(м²\).*100\s*%/);
    assert.match(text,/Разом \(шт\).*2\/4.*50\s*%/);
    assert.match(text,/Штукатурка.*10\/10.*100\s*%/);
    assert.match(text,/Фарбування · Обсяг недоступний/);
    flow.assertClean();
  } finally {await flow.context.close();await browser.close();}
});

test('approved work just below or above plan never appears to be exactly complete',async()=>{
  const browser=await launchBrowser();
  const flow=await openPage(browser,()=>{throw Error('No backend request expected');});
  try {
    const {page}=flow;
    const url=siteOrigin+'/qa-work-progress-boundary.html';
    await page.route(url,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><main></main>'}));
    await page.goto(url);
    await page.evaluate(async()=>{
      const {renderWorkProgress}=await import('/modules/work-progress.js');
      renderWorkProgress(document.querySelector('main'),[
        {description:'Штукатурка',planned_quantity:'100',approved_quantity:'99.99',unit:'м²'},
        {description:'Монтаж',planned_quantity:'100',approved_quantity:'100.01',unit:'шт'},
        {description:'Секція 1',planned_quantity:'0.1',approved_quantity:'0.3',unit:'м.п.'},
        {description:'Секція 2',planned_quantity:'0.2',approved_quantity:'0',unit:'м.п.'},
        {description:'Факт без плану',planned_quantity:'0',approved_quantity:'15',unit:'м²'},
      ]);
    });
    const text=await page.locator('main').innerText();
    assert.match(text,/Штукатурка · 99\.99\/100 м² · <100\s*%/);
    assert.match(text,/Разом \(м²\) · 99,99\/100 · <100\s*%/);
    assert.match(text,/Монтаж · 100\.01\/100 шт · >100\s*% · ПЕРЕВИЩЕННЯ \+0,01/);
    assert.match(text,/Разом \(шт\) · 100,01\/100 · >100\s*%/);
    assert.match(text,/Разом \(м\.п\.\) · 0,3\/0,3 · 100\s*%/);
    assert.match(text,/Факт без плану.*15 м².*Без планового обсягу/);
    flow.assertClean();
  } finally {await flow.context.close();await browser.close();}
});
