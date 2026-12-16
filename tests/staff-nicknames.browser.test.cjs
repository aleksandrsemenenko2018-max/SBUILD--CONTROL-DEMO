const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('owner confirms the exact worker and project before adding by nickname', async () => {
  const browser = await launchBrowser();
  const id = n => '20000000-0000-4000-8000-' + String(n).padStart(12, '0');
  const actor = { id: id(1), aud: 'authenticated' };
  const projects = [{ id:id(2), name:'Перший об’єкт' },{ id:id(3), name:'Другий об’єкт' }];
  const member = { member_id:id(4), full_name:'Олег Тест', nickname:'build_one' };
  const calls = [];
  const flow = await openPage(browser, ({method, pathname, body}) => {
    if (method === 'POST' && pathname === '/auth/v1/token')
      return {json:{access_token:'mock',refresh_token:'mock',expires_in:3600,user:actor}};
    if (pathname === '/auth/v1/user') return {json:actor};
    if (pathname.endsWith('/sbuild_profiles')) return {json:[{full_name:'Власник',role:'owner',active:true}]};
    if (pathname.endsWith('/sbuild_projects')) return {json:projects};
    if (pathname.endsWith('/sbuild_match_project_staff_nickname'))
      return {json:body.p_nickname === member.nickname ? [member] : []};
    if (pathname.endsWith('/sbuild_add_project_staff_by_nickname')) {
      calls.push(body);
      return {json:member.member_id};
    }
    if (pathname.startsWith('/rest/v1/')) return {json:[]};
  });
  try {
    const {page} = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill('owner@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('[data-open=invite]').click();
    const panel = page.locator('#staffNicknameAdd');
    await panel.locator('summary').click();
    const project = panel.getByLabel('Об’єкт');
    const nick = panel.getByLabel('Нік');
    const confirm = panel.getByRole('button',{name:'Підтвердити й додати'});
    await project.selectOption(projects[0].id);
    await nick.fill('@Build_One');
    await panel.getByRole('button',{name:'Знайти'}).click();
    await panel.getByText('Олег Тест · @build_one').waitFor();
    assert.deepEqual(calls,[]);
    await project.selectOption(projects[1].id);
    assert.equal(await confirm.isVisible(),false);
    await panel.getByRole('button',{name:'Знайти'}).click();
    await confirm.click();
    await panel.getByText('Працівник має доступ до вибраного об’єкта').waitFor();
    assert.deepEqual(calls,[{p_project_id:projects[1].id,p_nickname:member.nickname,p_confirm_member:member.member_id}]);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});
