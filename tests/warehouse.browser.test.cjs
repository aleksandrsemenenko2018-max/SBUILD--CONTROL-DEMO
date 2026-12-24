const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('records stock without duplicating its operation key after a network interruption', async () => {
  const browser = await launchBrowser();
  const transfers = [];
  const historyCalls = [];
  const guidance = [];
  const blockedQuestions = [];
  const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated' };
  const project = { id: '00000000-0000-4000-8000-000000000010', name: 'Склад QA', status: 'active' };
  const mock = async ({ method, pathname, body, searchParams }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') {
      return { json: { access_token: 'mock-access', refresh_token: 'mock-refresh', token_type: 'bearer', expires_in: 3600, user } };
    }
    if (method === 'GET' && pathname === '/auth/v1/user') return { json: user };
    if (method === 'POST' && pathname === '/rest/v1/rpc/sbuild_record_inventory_once') {
      transfers.push(body);
      return transfers.length === 1 ? { abort: 'failed' } : { json: '00000000-0000-4000-8000-000000000088' };
    }
    if (pathname.endsWith('/sbuild_record_blocked_financial_question')) {
      assert.deepEqual(body, { p_project_id: project.id });
      blockedQuestions.push(body);
      return { json: true };
    }
    if (pathname.endsWith('/sbuild_owner_financial_question_blocks')) {
      assert.equal(searchParams.get('p_project_id'), project.id);
      return { json: blockedQuestions.length ? [{ project_id: project.id, event_code: 'FINANCE_BLOCKED',
        event_minute: '2026-12-04T09:00:00Z' }] : [] };
    }
    if (pathname.endsWith('/sbuild_project_guidance')) {
      assert.equal(searchParams.get('p_project_id'), project.id);
      return { json: guidance.length ? [guidance.at(-1)] : [] };
    }
    if (pathname.endsWith('/sbuild_save_project_guidance')) {
      assert.equal(body.p_project_id, project.id);
      assert.equal(body.p_expected_version, guidance.length);
      assert.equal(body.p_source_url, 'https://example.invalid/specification');
      guidance.push({ guidance_id: body.p_guidance_id, version: guidance.length + 1, specialty_slug: body.p_specialty_slug,
        title: body.p_title, guidance: body.p_guidance, source_url: body.p_source_url,
        conditions: body.p_conditions, recorded_at: '2026-12-04T09:00:00Z' });
      return { json: guidance.length };
    }
    if (pathname.endsWith('/sbuild_project_guidance_revisions')) return { json: guidance.toReversed() };
    if (method === 'GET' && pathname.endsWith('/sbuild_find_inventory_movements')) {
      assert.equal(searchParams.get('p_project_id'), project.id);
      assert.equal(searchParams.get('p_search'), 'Фарба');
      assert.equal(searchParams.get('p_kind'), 'issue');
      assert.equal(searchParams.get('p_order'), 'oldest');
      assert.equal(searchParams.get('p_before_id'), null);
      return { json:[{ id:'qa-filtered',project_id:project.id,created_at:'2026-11-27T12:00:00Z',
        kind:'issue',material_name:'Фарба QA',unit:'кг',quantity:2 }] };
    }
    if (method === 'GET' && pathname.endsWith('/sbuild_inventory_movement_history')) {
      assert.equal(searchParams.get('p_project_id'), project.id);
      if (searchParams.get('p_start') !== '2026-11-27') return { json: [] };
      const cursor = searchParams.get('p_before_id');
      historyCalls.push({ cursor, end: searchParams.get('p_end') });
      const movement = index => ({
        id: '00000000-0000-4000-8000-' + String(index).padStart(12, '0'),
        project_id: project.id, created_at: '2026-11-27T12:00:00Z', kind: 'receipt', quantity: 1,
        material_name: 'Фікстура руху ' + index, unit: 'кг', purchase_price: 'PRIVATESYNTHETIC',
      });
      return { json: cursor && cursor !== 'null' ? [movement(31)]
        : Array.from({ length: 30 }, (_, i) => movement(i + 1)) };
    }
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
      if (pathname.endsWith('/sbuild_material_budgets')) return { json: [{ budget_amount: '100.00' }] };
      if (pathname.endsWith('/sbuild_inventory_balances')) {
        assert.equal(searchParams.get('project_id'), 'eq.' + project.id);
        return {json: [
          {material_name:'Ґрунтовка QA', quantity:'7.500', unit:'л'},
          {material_name:'Фарба QA', quantity:'3', unit:'кг'},
        ]};
      }
      if (pathname.endsWith('/sbuild_owner_expense_summary')) return { json: { total_amount: '90.00', items: [] } };
      if (pathname.endsWith('/sbuild_profiles')) return { json: [{ full_name: 'QA Owner', role: 'owner', active: true }] };
      if (pathname.endsWith('/sbuild_projects')) {
        await new Promise(resolve => setTimeout(resolve, 400));
        return { json: [project] };
      }
      return { json: [] };
    }
  };
  const flow = await openPage(browser, mock);
  try {
    const { page } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill('warehouse@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('.dash-tile[data-open="materials"]').click();
    await page.locator('#matProject option').filter({ hasText: project.name }).waitFor({ state: 'attached' });
    await page.locator('#matBudgetStatus').filter({ hasText: 'Досягнуто 90% ліміту' }).waitFor();
    const stock = page.getByRole('region', {name:'Залишки', exact:true});
    const stockTable = stock.getByRole('table');
    await stockTable.waitFor({state:'visible'});
    assert.deepEqual(await stockTable.getByRole('columnheader').allTextContents(), ['Матеріал','Кількість','Одиниця']);
    assert.deepEqual(await stockTable.getByRole('rowheader').allTextContents(), ['Ґрунтовка QA','Фарба QA']);
    assert.deepEqual(await stockTable.locator('tbody tr').first().getByRole('cell').allTextContents(), ['7.500','л']);
    await page.locator('#matReload').focus();
    await page.keyboard.press('Tab');
    assert.equal(await stock.evaluate(element => element === document.activeElement), true);
    const reference = page.locator('#materialReference');
    await reference.locator(':scope > summary').click();
    await reference.locator('select').nth(0).selectOption('ct17');
    await reference.locator('select').nth(1).selectOption('cl51');
    const referenceResult = reference.locator('[data-reference-result]');
    assert.match(await referenceResult.innerText(), /Ceresit вказує CT 17/);
    assert.match(await referenceResult.getByRole('link').getAttribute('href'), /^https:\/\/www\.ceresit\.ua\//);
    await reference.locator('select').nth(1).selectOption('rotband');
    assert.match(await referenceResult.innerText(), /підтвердження в довіднику немає/);
    const scan = reference.locator('[data-reference-scan]');
    await scan.locator('summary').click();
    await scan.getByLabel('13 цифр зі штрихкоду').fill('4820113531378');
    await scan.getByRole('button', { name: 'Знайти упаковку' }).click();
    await scan.getByRole('status').filter({ hasText: 'Knauf Rotband · 30 кг' }).waitFor();

    await reference.locator(':scope > summary').click();

    const form = page.locator('#matMoveForm');
    const button = form.locator('button');
    await form.locator('[name="material"]').fill('Штукатурка');
    await form.locator('[name="unit"]').fill('кг');
    await form.locator('[name="qty"]').fill('3');
    await form.locator('[name="cost"]').fill('14.30');
    await button.click();
    await page.locator('#matStatus').filter({ hasText: /fetch|network/i }).waitFor();
    await button.click();
    await page.locator('#matStatus').filter({ hasText: 'Рух збережено' }).waitFor();
    assert.equal(transfers.length, 2);
    assert.deepEqual(transfers[0], transfers[1]);
    assert.equal(transfers[0].p_project_id, project.id);
    assert.equal(transfers[0].p_quantity, 3);
    assert.equal(transfers[0].p_purchase_price, 14.3);
    assert.match(transfers[0].p_operation_id, /^[0-9a-f-]{36}$/i);
    const history = page.locator('#materialMovementHistory');
    await history.locator('summary').click();
    await history.getByText('За вибраний період рухів немає.').waitFor();
    await history.locator('[name=from]').fill('2026-11-27');
    await history.locator('[name=to]').fill('2026-11-27');
    await history.getByRole('button', { name: 'Показати рухи' }).click();
    await history.getByText(/Фікстура руху 30 ·/).waitFor();
    const nextMovement = history.getByRole('button', { name: 'Наступні рухи' });
    await nextMovement.focus();
    await nextMovement.press('Enter');
    const finalMovement = history.getByText(/Фікстура руху 31 ·/);
    await finalMovement.waitFor();
    assert.equal(await finalMovement.evaluate(row => row === document.activeElement), true);
    assert.equal(await history.locator('li').count(), 31);
    assert.equal(historyCalls.at(-1).cursor, '00000000-0000-4000-8000-000000000030');
    assert.ok(historyCalls.every(call => call.end === '2026-11-27'));
    assert.doesNotMatch(await history.innerText(), /PRIVATESYNTHETIC/);
    await history.getByLabel('Пошук матеріалу').fill('Фарба');
    await history.getByLabel('Вид руху').selectOption('issue');
    await history.getByLabel('Сортування').selectOption('oldest');
    await history.getByRole('button',{name:'Показати рухи'}).click();
    await history.getByText(/Фарба QA · 2 кг/).waitFor();
    assert.equal(await history.locator('li').count(),1);
    assert.equal(await history.getByRole('button',{name:'Наступні рухи'}).isVisible(),false);
    const guides = page.locator('#projectKnowledgeGuidance');
    await guides.locator('summary').first().click();
    await guides.getByLabel('Спеціальність').selectOption('plaster');
    await guides.getByLabel('Назва настанови').fill('Підготовка основи QA');
    await guides.getByLabel('Технологічна настанова').fill('Опис погодженої підготовки QA');
    await guides.getByLabel('Джерело HTTPS').fill('https://example.invalid/specification');
    await guides.getByRole('button', { name: 'Зберегти редакцію' }).click();
    await guides.getByText('Редакцію збережено.', { exact: true }).waitFor();
    assert.equal(await guides.getByRole('link', { name: 'Джерело' }).getAttribute('href'),
      'https://example.invalid/specification');
    await guides.getByRole('button', { name: 'Редагувати настанову' }).click();
    await guides.getByLabel('Технологічна настанова').fill('Перевірено за редакцією проєкту QA');
    await guides.getByRole('button', { name: 'Зберегти редакцію' }).click();
    await guides.getByText(/Штукатурні роботи · Редакція 2/).waitFor();
    await guides.getByText('Історія редакцій', { exact: true }).click();
    await guides.getByText(/v1 · Підготовка основи QA · Опис погодженої підготовки QA/).waitFor();
    assert.equal(guidance[0].guidance_id, guidance[1].guidance_id);
    const helper = page.locator('#localConstructionHelper');
    await helper.locator('summary').first().click();
    const question = helper.getByLabel('Запитання про відомий матеріал');
    await question.fill('Knauf Rotband');
    await helper.getByRole('button', { name: 'Знайти в довіднику' }).click();
    await helper.getByText(/Knauf Rotband · Витрата/).waitFor();
    await question.fill('Кошторисна сума QA 98765 грн');
    await helper.getByRole('button', { name: 'Знайти в довіднику' }).click();
    await helper.getByText(/Фінансові дані доступні у фінансовому кабінеті/).waitFor();
    assert.equal(await question.inputValue(), '');
    assert.doesNotMatch(await helper.innerText(), /98765/);
    await helper.getByText('Заблоковані фінансові запитання', { exact: true }).click();
    await helper.getByText(/Фінансове запитання заблоковано/).waitFor();
    assert.deepEqual(blockedQuestions, [{ p_project_id: project.id }]);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});
