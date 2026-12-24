const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('requires consent to stage calculator output and a separate submit for procurement', async () => {
  const browser = await launchBrowser();
  const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated' };
  const project = { id: '00000000-0000-4000-8000-000000000010', name: 'Об’єкт QA', status: 'active' };
  const zone = { id: '00000000-0000-4000-8000-000000000011', name: 'Кімната QA' };
  const submissions = [];
  const flow = await openPage(browser, ({ method, pathname, body }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') {
      return { json: { access_token: 'mock-access', refresh_token: 'mock-refresh', expires_in: 3600, user } };
    }
    if (method === 'GET' && pathname === '/auth/v1/user') return { json: user };
    if (method === 'POST' && pathname === '/rest/v1/sbuild_material_requests') {
      submissions.push(body);
      return { status: 201, json: {} };
    }
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
      if (pathname.endsWith('/sbuild_profiles')) return { json: [{ full_name: 'QA Owner', role: 'owner', active: true }] };
      if (pathname.endsWith('/sbuild_projects')) return { json: [project] };
      if (pathname.endsWith('/sbuild_zones')) return { json: [zone] };
      return { json: [] };
    }
  });
  try {
    const { page } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill('warehouse@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('[data-open="materials"]').click();
    const request = page.locator('#matRequestForm');
    const material = request.locator('[name="material"]');
    const projectZone = page.locator('#matZone');
    await projectZone.locator('option').filter({ hasText: zone.name }).waitFor({ state: 'attached' });
    await projectZone.selectOption(zone.id);
    await material.fill('Ручна чернетка');
    await request.locator('[name="work"]').fill('Оздоблення');

    await page.locator('#sbuildMaterialCalculator > summary').click();
    const calculator = page.locator('#materialCalculatorForm');
    await calculator.locator('[name="area"]').fill('10');
    await calculator.locator('[name="thickness"]').fill('2');
    await calculator.locator('[name="rate"]').fill('0.93');
    await calculator.locator('[name="packageSize"]').fill('25');
    await calculator.getByRole('button', { name: 'Розрахувати' }).click();
    await page.locator('#materialCalculatorResult').filter({
      hasText: 'Покриття одним мішком без запасу: 13,44086022 м²'
    }).waitFor();
    await page.locator('#materialCalculatorRequestMode').selectOption('packaged');

    const transfer = calculator.getByRole('button', { name: 'Перенести в чернетку заявки' });
    page.once('dialog', dialog => dialog.dismiss());
    await transfer.click();
    assert.equal(await material.inputValue(), 'Ручна чернетка');
    assert.equal(await projectZone.inputValue(), zone.id);

    let confirmation;
    page.once('dialog', dialog => { confirmation = dialog.message(); return dialog.accept(); });
    await transfer.click();
    assert.match(confirmation, /Штукатурка · 1 міш\./);
    assert.match(confirmation, /буде замінено/);
    assert.equal(await material.inputValue(), 'Штукатурка');
    assert.equal(await request.locator('[name="qty"]').inputValue(), '1');
    assert.equal(await request.locator('[name="unit"]').inputValue(), 'міш.');
    assert.equal(await request.locator('[name="work"]').inputValue(), 'Оздоблення');
    assert.equal(await projectZone.inputValue(), '');
    assert.equal(submissions.length, 0);
    await page.locator('#matRequestDraftStatus').filter({ hasText: 'Чернетку заповнено' }).waitFor();

    await calculator.locator('[name="thickness"]').fill('3');
    await transfer.waitFor({ state: 'hidden' });
    assert.equal(await material.inputValue(), 'Штукатурка');
    await projectZone.selectOption(zone.id);
    await request.getByRole('button', { name: 'Надіслати заявку' }).click();
    await page.locator('#matStatus').filter({ hasText: 'Заявку створено' }).waitFor();
    assert.equal(submissions.length,1);
    const {id,...requestData}=submissions[0];
    assert.match(id,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    assert.deepEqual(requestData, {
      project_id: project.id, zone_id: zone.id, work_type: 'Оздоблення',
      material_name: 'Штукатурка', unit: 'міш.', quantity: 1, requested_by: user.id, status: 'requested'
    });
    const kind = calculator.locator('[name="kind"]');
    const mode = page.locator('#materialCalculatorRequestMode');
    const result = page.locator('#materialCalculatorResult');
    await kind.selectOption('tile');
    await calculator.locator('[name="area"]').fill('18.1');
    await calculator.locator('[name="tileLength"]').fill('600');
    await calculator.locator('[name="tileWidth"]').fill('300');
    await calculator.locator('[name="packageSize"]').fill('6');
    await calculator.locator('[name="reserve"]').fill('8');
    await calculator.getByRole('button', { name: 'Розрахувати' }).click();
    assert.match(await result.innerText(), /109 шт\..*19 кор\./);
    await mode.selectOption('packaged');
    page.once('dialog', dialog => dialog.accept());
    await transfer.click();
    assert.equal(await material.inputValue(), 'Облицювальна плитка');
    assert.equal(await request.locator('[name="unit"]').inputValue(), 'кор.');
    assert.equal(await request.locator('[name="qty"]').inputValue(), '19');

    await kind.selectOption('grout');
    await calculator.locator('[name="area"]').fill('18.1');
    await calculator.locator('[name="rate"]').fill('0.4');
    await calculator.locator('[name="packageSize"]').fill('2');
    await calculator.getByRole('button', { name: 'Розрахувати' }).click();
    assert.match(await result.innerText(), /7,8192 кг.*4 пак\./);

    await kind.selectOption('concrete');
    await calculator.locator('[name="area"]').fill('20.24');
    await calculator.locator('[name="thickness"]').fill('80');
    await calculator.locator('[name="reserve"]').fill('6');
    await calculator.getByRole('button', { name: 'Розрахувати' }).click();
    assert.match(await result.innerText(), /1,716352 м³/);
    assert.equal(await mode.locator('option').count(), 1);
    page.once('dialog', dialog => dialog.accept());
    await transfer.click();
    assert.equal(await material.inputValue(), 'Бетонна суміш');
    assert.equal(await request.locator('[name="unit"]').inputValue(), 'м³');
    assert.equal(await request.locator('[name="qty"]').inputValue(), '1.717');
    const guidance = page.locator('#materialCalculatorGuidance');
    await kind.selectOption('paintVolume');
    await calculator.locator('[name="area"]').fill('50');
    await calculator.locator('[name="coats"]').fill('2');
    await calculator.locator('[name="rate"]').fill('140');
    await calculator.locator('[name="packageSize"]').fill('5');
    await calculator.locator('[name="reserve"]').fill('10');
    await calculator.getByRole('button', { name: 'Розрахувати' }).click();
    assert.match(await result.innerText(), /15,4 л.*4 пак[.]/);
    assert.match(await guidance.getByRole('link').getAttribute('href'), /^https:\/\/www[.]caparol[.]ua\//);

    await kind.selectOption('paintMass');
    await calculator.locator('[name="area"]').fill('50');
    await calculator.locator('[name="coats"]').fill('2');
    await calculator.locator('[name="rate"]').fill('8');
    await calculator.locator('[name="packageSize"]').fill('7');
    await calculator.locator('[name="reserve"]').fill('4');
    await calculator.getByRole('button', { name: 'Розрахувати' }).click();
    assert.match(await result.innerText(), /13 кг.*2 пак[.]/);
    assert.match(await guidance.getByRole('link').getAttribute('href'), /^https:\/\/www[.]sniezka[.]ua\//);

    await kind.selectOption('primer');
    assert.equal(await calculator.locator('[name="coats"]').count(), 0);
    await calculator.locator('[name="area"]').fill('38');
    await calculator.locator('[name="rate"]').fill('0.15');
    await calculator.locator('[name="packageSize"]').fill('5');
    await calculator.locator('[name="reserve"]').fill('10');
    await calculator.getByRole('button', { name: 'Розрахувати' }).click();
    assert.match(await result.innerText(), /6,27 л.*2 пак[.]/);
    assert.match(await guidance.getByRole('link').getAttribute('href'), /CERESIT-CT-17-uk_UA[.]pdf$/);
    page.once('dialog', dialog => dialog.accept());
    await transfer.click();
    assert.equal(await material.inputValue(), 'Ґрунтівка');
    assert.equal(await request.locator('[name="qty"]').inputValue(), '6.27');
    assert.equal(await request.locator('[name="unit"]').inputValue(), 'л');
    for (const sample of [
      { kind: 'starterPutty', title: 'Стартова шпаклівка', thickness: '3', rate: '1.1',
        packageSize: '20', reserve: '10', displayed: '29,04', quantity: '29.04' },
      { kind: 'finishingPutty', title: 'Фінішна шпаклівка', thickness: '0.8', rate: '0.9',
        packageSize: '5', reserve: '0', displayed: '5,76', quantity: '5.76' }
    ]) {
      await kind.selectOption(sample.kind);
      for (const [name, value] of Object.entries({
        area: '8', thickness: sample.thickness, rate: sample.rate,
        packageSize: sample.packageSize, reserve: sample.reserve
      })) {
        await calculator.locator('[name="' + name + '"]').fill(value);
      }
      await calculator.getByRole('button', { name: 'Розрахувати' }).click();
      assert.ok((await result.innerText()).includes(sample.displayed + ' кг'));
      assert.match(await result.innerText(), /2 міш[.]/);
      await mode.selectOption('measured');
      page.once('dialog', dialog => dialog.accept());
      await transfer.click();
      assert.equal(await material.inputValue(), sample.title);
      assert.equal(await request.locator('[name="qty"]').inputValue(), sample.quantity);
      assert.equal(await request.locator('[name="unit"]').inputValue(), 'кг');
      assert.equal(submissions.length, 1);
    }
    for (const [type, title] of [
      ['aluminumCorners', 'Алюмінієвий кутик'],
      ['perforatedCorners', 'Перфорований кутик'],
      ['facadeCorners', 'Фасадний кутик']
    ]) {
      await kind.selectOption(type);
      for (const [name, value] of Object.entries({
        edges: '1900; 2\n1000; 2', stockLength: '3000', packageSize: '2',
        sawKerf: '2', reuseOffcuts: '1', reserve: '50'
      })) {
        await calculator.locator('[name="' + name + '"]').fill(value);
      }
      await calculator.getByRole('button', { name: 'Розрахувати' }).click();
      assert.match(await result.innerText(), /3 шт[.].*2 пак[.]/);
      await mode.selectOption('packaged');
      page.once('dialog', dialog => dialog.accept());
      await transfer.click();
      assert.equal(await material.inputValue(), title);
      assert.equal(await request.locator('[name="qty"]').inputValue(), '2');
      assert.equal(await request.locator('[name="unit"]').inputValue(), 'пак.');
      assert.equal(submissions.length, 1);
    }
    for (const [type, sheets] of [['drywallVertical', 6], ['drywallHorizontal', 7]]) {
      await kind.selectOption(type);
      for (const [name, value] of Object.entries({
        wallWidth: '3600', wallHeight: '2500', sheetWidth: '1200', sheetLength: '2500',
        layers: '2', rowStagger: '600', layerStagger: '1200', crossStagger: '600', reserve: '0'
      })) {
        await calculator.locator('[name="' + name + '"]').fill(value);
      }
      await calculator.getByRole('button', { name: 'Розрахувати' }).click();
      const drywallResult = await result.innerText();
      assert.ok(drywallResult.includes(sheets + ' шт.'));
      assert.match(drywallResult, /Шар 1:.*Шар 2:/);
      page.once('dialog', dialog => dialog.accept());
      await transfer.click();
      assert.equal(await material.inputValue(), 'Лист гіпсокартону');
      assert.equal(await request.locator('[name="qty"]').inputValue(), String(sheets));
      assert.equal(await request.locator('[name="unit"]').inputValue(), 'шт.');
      assert.equal(submissions.length, 1);
    }
    await kind.selectOption('hangerAnchors');
    for (const [name, value] of Object.entries({
      width: '2400', length: '3600', leftOffset: '300', rightOffset: '300',
      startOffset: '200', endOffset: '400', maxRowGap: '600', maxHangerGap: '900',
      anchorsPerHanger: '2', reserve: '11'
    })) {
      await calculator.locator('[name="' + name + '"]').fill(value);
    }
    await calculator.getByRole('button', { name: 'Розрахувати' }).click();
    assert.match(await result.innerText(), /Підвіс · 23 шт[.].*Анкер для підвісу · 46 шт[.]/);
    await mode.selectOption('profile-1');
    page.once('dialog', dialog => dialog.accept());
    await transfer.click();
    assert.equal(await material.inputValue(), 'Анкер для підвісу');
    assert.equal(await request.locator('[name="qty"]').inputValue(), '46');
    assert.equal(submissions.length, 1);
    await kind.selectOption('cableProjectLoad');
    for (const [name, value] of Object.entries({
      voltage: '230', current: '16', maxDropPercent: '4', candidates: '4; 25; 0,46\n1,5; 14; 0,5\n2,5; 20; 0,76'
    })) {
      await calculator.locator('[name="' + name + '"]').fill(value);
    }
    await calculator.getByRole('button', { name: 'Розрахувати' }).click();
    const cableResult = await result.innerText();
    assert.match(cableResult, /введеним межам: 4 мм²/);
    assert.match(cableResult, /4 мм² · межа струму 20 А.*4\s?416 Вт/);
    assert.equal(await transfer.isVisible(), false);
    await calculator.locator('[name="current"]').fill('21');
    await calculator.getByRole('button', { name: 'Розрахувати' }).click();
    assert.match(await result.innerText(), /Жоден варіант/);
    assert.equal(submissions.length, 1);
    await kind.selectOption('waterproofing');
    assert.equal(await calculator.locator('[name="coats"]').count(), 0);
    for (const [name, value] of Object.entries({ area: '24', rate: '1.5', packageSize: '5', reserve: '12.5' })) {
      await calculator.locator('[name="' + name + '"]').fill(value);
    }
    await calculator.getByRole('button', { name: 'Розрахувати' }).click();
    assert.match(await result.innerText(), /40,5 кг.*9 пак[.]/);
    assert.match(await guidance.getByRole('link').getAttribute('href'), /CERESIT-CL-51-uk_UA[.]pdf$/);
    await mode.selectOption('packaged');
    page.once('dialog', dialog => dialog.accept());
    await transfer.click();
    assert.equal(await material.inputValue(), 'Обмазувальна гідроізоляція');
    assert.equal(await request.locator('[name="qty"]').inputValue(), '9');
    assert.equal(await request.locator('[name="unit"]').inputValue(), 'пак.');
    await kind.selectOption('roofMembrane');
    for (const [name, value] of Object.entries({
      spanWidth: '3800', stripLength: '6000', rollWidth: '1500', rollLength: '10000', sideOverlap: '150', reserve: '0'
    })) {
      await calculator.locator('[name="' + name + '"]').fill(value);
    }
    await calculator.getByRole('button', { name: 'Розрахувати' }).click();
    assert.match(await result.innerText(), /3 рул[.].*Основні смуги: 3.*Цілі смуги з рулону: 1/);
    assert.match(await guidance.getByRole('link').getAttribute('href'), /proclima[.]com/);
    page.once('dialog', dialog => dialog.accept());
    await transfer.click();
    assert.equal(await material.inputValue(), 'Покрівельна мембрана');
    assert.equal(await request.locator('[name="qty"]').inputValue(), '3');
    assert.equal(await request.locator('[name="unit"]').inputValue(), 'рул.');
    await kind.selectOption('cn69Screed');
    await calculator.locator('[name="area"]').fill('12');
    await calculator.locator('[name="thickness"]').fill('2');
    await calculator.locator('[name="reserve"]').fill('10');
    await calculator.getByRole('button', { name: 'Розрахувати' }).click();
    assert.match(await result.innerText(), /понад 2 мм і до 40 мм/);
    assert.ok(await transfer.isHidden());

    await calculator.locator('[name="thickness"]').fill('5');
    await calculator.getByRole('button', { name: 'Розрахувати' }).click();
    assert.match(await result.innerText(), /118,8 кг.*5 міш[.]/);
    assert.match(await guidance.getByRole('link').getAttribute('href'), /CERESIT-CN-69-uk_UA[.]pdf$/);
    await mode.selectOption('packaged');
    page.once('dialog', dialog => dialog.accept());
    await transfer.click();
    assert.equal(await material.inputValue(), 'Ceresit CN 69 Nivel Super');
    assert.equal(await request.locator('[name="qty"]').inputValue(), '5');
    assert.equal(await request.locator('[name="unit"]').inputValue(), 'міш.');
    await kind.selectOption('windowProfiles');
    for (const [name, value] of Object.entries({
      width: '1.2', height: '1.5', horizontalSides: '1', windows: '2', reserve: '25'
    })) {
      await calculator.locator('[name="' + name + '"]').fill(value);
    }
    await calculator.getByRole('button', { name: 'Розрахувати' }).click();
    assert.match(await result.innerText(), /10,5 м/);
    page.once('dialog', dialog => dialog.accept());
    await transfer.click();
    assert.equal(await material.inputValue(), 'Профіль віконного примикання');
    assert.equal(await request.locator('[name="qty"]').inputValue(), '10.5');
    assert.equal(await request.locator('[name="unit"]').inputValue(), 'м');
    await kind.selectOption('wallStudProfiles');
    for (const [name, value] of Object.entries({
      wallLength: '3600', studLength: '2600', spacing: '600', reserve: '10'
    })) {
      await calculator.locator('[name="' + name + '"]').fill(value);
    }
    await calculator.getByRole('button', { name: 'Розрахувати' }).click();
    assert.match(await result.innerText(), /20,8 м/);
    page.once('dialog', dialog => dialog.accept());
    await transfer.click();
    assert.equal(await material.inputValue(), 'Стійковий профіль прямої стіни');
    assert.equal(await request.locator('[name="qty"]').inputValue(), '20.8');
    assert.equal(await request.locator('[name="unit"]').inputValue(), 'м');
    for (const [calculatorKind, inputs, name, metres] of [
      ['partitionStudProfiles', {
        wallLength: '3600', studLength: '2600', spacing: '600', leftSpan: '1200',
        doorSpan: '900', shortStudLength: '500', reserve: '0'
      }, 'Перегородка з дверима · стійкові профілі', '18.7'],
      ['partitionTrackProfiles', {
        wallLength: '3600', floorGap: '900', headerLength: '1100', reserve: '0'
      }, 'Перегородка з дверима · напрямні профілі', '7.4']
    ]) {
      await kind.selectOption(calculatorKind);
      for (const [field, value] of Object.entries(inputs)) {
        await calculator.locator('[name="' + field + '"]').fill(value);
      }
      await calculator.getByRole('button', { name: 'Розрахувати' }).click();
      page.once('dialog', dialog => dialog.accept());
      await transfer.click();
      assert.equal(await material.inputValue(), name);
      assert.equal(await request.locator('[name="qty"]').inputValue(), metres);
      assert.equal(await request.locator('[name="unit"]').inputValue(), 'м');
    }
    await kind.selectOption('multiOpeningPartition');
    for (const [name, value] of Object.entries({
      wallLength: '6000', studLength: '2600', spacing: '600', reserve: '0',
      openings: '1200; 900; 500; 850; 1100\n3600; 1200; 450; 1150; 0',
      reinforcement: 'UA 75; 2600; 2',
    })) {
      await calculator.locator('[name="' + name + '"]').fill(value);
    }
    await calculator.getByRole('button', { name: 'Розрахувати' }).click();
    assert.match(await result.innerText(), /стійковий профіль · 26,95 м/);
    assert.match(await result.innerText(), /напрямний профіль · 11,1 м/);
    await page.locator('#materialCalculatorRequestMode').selectOption('profile-2');
    page.once('dialog', dialog => dialog.accept());
    await transfer.click();
    assert.equal(await material.inputValue(), 'Підсилення · UA 75');
    assert.equal(await request.locator('[name="qty"]').inputValue(), '5.2');
    assert.equal(await request.locator('[name="unit"]').inputValue(), 'м');
    for (const [calculatorKind, inputs, name, mass] of [
      ['starterPutty', { area: '20', thickness: '3', rate: '1.25', packageSize: '20', reserve: '10' },
        'Стартова шпаклівка', '82.5'],
      ['finishingPutty', { area: '20', thickness: '0.5', rate: '0.8', packageSize: '8', reserve: '5' },
        'Фінішна шпаклівка', '8.4']
    ]) {
      await kind.selectOption(calculatorKind);
      for (const [field, value] of Object.entries(inputs)) {
        await calculator.locator('[name="' + field + '"]').fill(value);
      }
      await calculator.getByRole('button', { name: 'Розрахувати' }).click();
      await mode.selectOption('measured');
      page.once('dialog', dialog => dialog.accept());
      await transfer.click();
      assert.equal(await material.inputValue(), name);
      assert.equal(await request.locator('[name="qty"]').inputValue(), mass);
      assert.equal(await request.locator('[name="unit"]').inputValue(), 'кг');
    }
    assert.equal(submissions.length, 1);
    const submissionCount = submissions.length;
    await kind.selectOption('cableProjectLoad');
    await calculator.locator('[name=voltage]').fill('230');
    await calculator.locator('[name=current]').fill('16');
    await calculator.locator('[name=maxDropPercent]').fill('4');
    await calculator.locator('[name=candidates]').fill('4; 25; 0,46\n1,5; 14; 0,5\n2,5; 20; 0,76');
    await calculator.getByRole('button', { name: 'Розрахувати' }).click();
    await result.getByText(/Найменший переріз, що відповідає введеним межам: 4 мм²/).waitFor();
    assert.match(await result.innerText(), /4 мм² · межа струму 20 А/u);
    assert.match(await result.innerText(), /перевищено: падіння напруги/u);
    await transfer.waitFor({ state: 'hidden' });
    await calculator.locator('[name=current]').fill('21');
    await calculator.getByRole('button', { name: 'Розрахувати' }).click();
    await result.getByText(/Жоден варіант не відповідає обом введеним межам/).waitFor();
    assert.equal(submissions.length, submissionCount);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('on a narrow screen a pending material request cannot erase a newer calculator draft', async () => {
  const browser = await launchBrowser();
  const user = {id:'00000000-0000-4000-8000-000000000001',aud:'authenticated'};
  const project = {id:'00000000-0000-4000-8000-000000000010',name:'Синтетичний об’єкт',status:'active'};
  const zone = {id:'00000000-0000-4000-8000-000000000011',name:'Кімната QA'};
  const submissions = [];
  let announce, release;
  const started = new Promise(resolve=>{announce=resolve;});
  const delay = new Promise(resolve=>{release=resolve;});
  const flow = await openPage(browser,({method,pathname,body})=>{
    if(method==='POST'&&pathname==='/auth/v1/token')
      return {json:{access_token:'mock-access',refresh_token:'mock-refresh',expires_in:3600,token_type:'bearer',user}};
    if(method==='GET'&&pathname==='/auth/v1/user')return {json:user};
    if(pathname==='/rest/v1/sbuild_material_requests'&&method==='POST'){
      submissions.push(body);
      if(submissions.length===1){
        announce();
        return delay.then(()=>({status:201,json:{}}));
      }
      return {status:201,json:{}};
    }
    if(method==='GET'&&pathname.startsWith('/rest/v1/')){
      if(pathname.endsWith('/sbuild_profiles'))return {json:[{full_name:'QA Owner',role:'owner',active:true}]};
      if(pathname.endsWith('/sbuild_projects'))return {json:[project]};
      if(pathname.endsWith('/sbuild_zones'))return {json:[zone]};
      return {json:[]};
    }
  },{viewport:{width:390,height:844}});
  try {
    const {page}=flow;
    await page.goto(siteOrigin+'/app.html');
    await page.waitForFunction(()=>typeof document.querySelector('#login').onsubmit==='function');
    await page.locator('#email').fill('warehouse@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('[data-open="materials"]').click();
    const request=page.locator('#matRequestForm');
    const material=request.locator('[name="material"]');
    const quantity=request.locator('[name="qty"]');
    const projectZone=page.locator('#matZone');
    const submit=request.getByRole('button',{name:'Надіслати заявку'});
    await projectZone.selectOption(zone.id);
    await material.fill('Синтетична стара заявка');
    await quantity.fill('4');
    await request.locator('[name="work"]').fill('Оздоблення');
    await request.locator('[name="unit"]').fill('шт');
    await submit.click();
    await started;
    try {
      await page.locator('#sbuildMaterialCalculator > summary').click();
      const calculator=page.locator('#materialCalculatorForm');
      for(const [field,value] of [['area','10'],['thickness','2'],['rate','0.93'],['packageSize','25']])
        await calculator.locator('[name="'+field+'"]').fill(value);
      await calculator.getByRole('button',{name:'Розрахувати'}).click();
      await page.locator('#materialCalculatorRequestMode').selectOption('packaged');
      page.once('dialog',dialog=>dialog.accept());
      await calculator.getByRole('button',{name:'Перенести в чернетку заявки'}).click();
      assert.equal(await material.inputValue(),'Штукатурка');
      assert.equal(await quantity.inputValue(),'1');
      assert.equal(await projectZone.inputValue(),'');
      assert.equal(submissions.length,1);
    } finally { release(); }
    await page.locator('#matStatus').filter({hasText:/Заявку створено/}).waitFor();
    assert.equal(await material.inputValue(),'Штукатурка');
    assert.equal(await quantity.inputValue(),'1');
    assert.equal(await request.locator('[name="unit"]').inputValue(),'міш.');
    assert.equal(await projectZone.inputValue(),'');
    assert.match(await page.locator('#matStatus').textContent(),/нова чернетка не надіслана/i);
    await projectZone.selectOption(zone.id);
    await submit.click();
    await page.waitForFunction(()=>document.querySelector('#matRequestForm [name=material]').value==='');
    assert.deepEqual(submissions.map(row=>[row.material_name,row.quantity,row.zone_id]),[
      ['Синтетична стара заявка',4,zone.id],['Штукатурка',1,zone.id],
    ]);
    flow.assertClean();
  }finally{release();await flow.context.close();await browser.close();}
});

test('changing only the zone keeps the unsent material draft after an earlier request completes',async()=>{
  const browser=await launchBrowser();
  const user={id:'00000000-0000-4000-8000-000000000001',aud:'authenticated'};
  const project={id:'00000000-0000-4000-8000-000000000010',name:'Синтетичний об’єкт',status:'active'};
  const zones=[
    {id:'00000000-0000-4000-8000-000000000011',name:'Синтетична кімната A'},
    {id:'00000000-0000-4000-8000-000000000012',name:'Синтетична кімната B'},
  ];
  let announce,release;
  const started=new Promise(resolve=>{announce=resolve;});
  const blocked=new Promise(resolve=>{release=resolve;});
  const writes=[];
  const flow=await openPage(browser,({method,pathname,body})=>{
    if(method==='POST'&&pathname==='/auth/v1/token')
      return {json:{access_token:'mock-access',refresh_token:'mock-refresh',expires_in:3600,token_type:'bearer',user}};
    if(method==='GET'&&pathname==='/auth/v1/user')return {json:user};
    if(method==='POST'&&pathname==='/rest/v1/sbuild_material_requests'){
      writes.push(body);
      announce();
      return blocked.then(()=>({status:201,json:{}}));
    }
    if(method==='GET'&&pathname.startsWith('/rest/v1/')){
      if(pathname.endsWith('/sbuild_profiles'))return {json:[{full_name:'QA Owner',role:'owner',active:true}]};
      if(pathname.endsWith('/sbuild_projects'))return {json:[project]};
      if(pathname.endsWith('/sbuild_zones'))return {json:zones};
      return {json:[]};
    }
  },{viewport:{width:390,height:844}});
  try {
    const {page}=flow;
    await page.goto(siteOrigin+'/app.html');
    await page.waitForFunction(()=>typeof document.querySelector('#login').onsubmit==='function');
    await page.locator('#email').fill('warehouse@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('[data-open="materials"]').click();
    const request=page.locator('#matRequestForm');
    const zone=page.locator('#matZone');
    await zone.selectOption(zones[0].id);
    const values={material:'Синтетична ґрунтівка',work:'Оздоблення',unit:'л',qty:'2'};
    for(const [name,value] of Object.entries(values))await request.locator('[name="'+name+'"]').fill(value);
    await request.getByRole('button',{name:'Надіслати заявку'}).click();
    await started;
    await zone.selectOption(zones[1].id);
    release();
    await page.locator('#matStatus').filter({hasText:/Заявку створено/}).waitFor();
    for(const [name,value] of Object.entries(values))assert.equal(await request.locator('[name="'+name+'"]').inputValue(),value);
    assert.equal(await zone.inputValue(),zones[1].id);
    assert.match(await page.locator('#matStatus').textContent(),/нова чернетка не надіслана/i);
    assert.deepEqual(writes.map(row=>row.zone_id),[zones[0].id]);
    flow.assertClean();
  }finally{release();await flow.context.close();await browser.close();}
});
