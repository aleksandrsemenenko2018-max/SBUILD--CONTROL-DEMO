const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('shows a conditional manufacturer rate, compatibility, and a verified package locally', async () => {
  const browser = await launchBrowser();
  const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated' };
  const flow = await openPage(browser, ({ method, pathname }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') {
      return { json: { access_token: 'mock-access', refresh_token: 'mock-refresh', expires_in: 3600, user } };
    }
    if (method === 'GET' && pathname === '/auth/v1/user') return { json: user };
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
      return { json: pathname.endsWith('/sbuild_profiles') ? [{ full_name: 'QA', role: 'worker', active: true }] : [] };
    }
  });
  try {
    const { page } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill('guidance@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('nav [data-tab="reports"]').click();
    const catalog = page.locator('#materialReference');
    await catalog.locator(':scope > summary').click();
    await catalog.getByText('Армований захисний шар · 4–6 кг/м²').waitFor();
    await catalog.getByText('Мозаїка 5 × 5 см, шов 3 мм · 0,7 кг/м²').waitFor();

    const documentSearch = catalog.getByLabel('Документація виробника');
    await documentSearch.fill('CT-17');
    const documents = catalog.locator('[data-reference-products]');
    assert.equal(await documents.getByRole('heading', { level: 3 }).count(), 1);
    assert.match(await documents.getByRole('link', { name: 'Технічний лист' }).getAttribute('href'),
      /CERESIT-CT-17-uk_UA\.pdf$/);
    await documentSearch.fill('CT-170');
    await catalog.getByRole('status').filter({ hasText: 'немає підтвердженої документації' }).waitFor();
    await documentSearch.fill('');

    const pair = catalog.locator('select');
    await pair.nth(0).selectOption('uniflott');
    await pair.nth(1).selectOption('kurt');
    const answer = catalog.locator('[data-reference-result]');
    assert.match(await answer.innerText(), /крайками AK, SFK/);
    assert.match(await answer.getByRole('link').getAttribute('href'), /^https:\/\/knauf\.com\/api\/download-center/);
    await pair.nth(1).selectOption('ct325');
    assert.match(await answer.innerText(), /підтвердження в довіднику немає/);

    const primer = catalog.locator('[data-reference-primer]');
    await primer.locator('summary').click();
    await primer.getByLabel('Тип основи').selectOption('mineral');
    await primer.getByLabel('Вбирання основи').selectOption('absorbent');
    await primer.getByLabel('Стан основи').selectOption('prepared');
    await primer.getByRole('button', { name: 'Звірити умови застосування' }).click();
    await primer.getByText(/Вбирна мінеральна основа відповідає/).waitFor();
    assert.match(await primer.getByRole('link').getAttribute('href'), /CERESIT-CT-17-uk_UA\.pdf$/);
    await primer.getByLabel('Стан основи').selectOption('unchecked');
    assert.equal(await primer.getByText(/Вбирна мінеральна основа відповідає/).count(), 0);
    await primer.getByRole('button', { name: 'Звірити умови застосування' }).click();
    await primer.getByText(/підтвердження сумісності в довіднику немає/).waitFor();

    await primer.locator('select[name=primerProduct]').selectOption('ct16');
    await primer.getByLabel('Наступне покриття').selectOption('decorative');
    await primer.getByLabel('Стан основи').selectOption('prepared');
    await primer.getByRole('button', { name: 'Звірити умови застосування' }).click();
    await primer.getByText(/Підготовлена мінеральна основа під декоративну штукатурку/).waitFor();
    assert.equal(await primer.getByRole('link').getAttribute('href'), 'https://datasheets.tdx.henkel.com/CERESIT-CT-16-uk_UA.pdf');

    const sequence = catalog.locator('[data-reference-cl51-sequence]');
    await sequence.locator('summary').click();
    await sequence.getByLabel('Умови').selectOption('interior-tiled-wet-room');
    await sequence.locator('select[name=substrate]').selectOption('prepared-mineral');
    await sequence.getByLabel('Основа проґрунтована CT 17').check();
    await sequence.getByLabel('Кути та проходи').selectOption('taped');
    await sequence.getByLabel('Другий шар уже розпочато').check();
    await sequence.getByRole('button', {name:'Перевірити наступний крок'}).click();
    await sequence.getByText(/Не продовжуйте/).waitFor();
    await sequence.getByLabel('Перший шар затвердів').check();
    await sequence.getByRole('button', {name:'Перевірити наступний крок'}).click();
    await sequence.getByText(/Позначки не замінюють огляд/).waitFor();
    const scan = catalog.locator('[data-reference-scan]');
    await scan.locator(':scope > summary').click();
    await scan.locator('[name="code"]').fill('4003982245694');
    await scan.locator('form button').click();
    assert.match(await scan.getByRole('status').innerText(), /Knauf Uniflott · 5 кг/);
    assert.ok(!flow.seen.some(request => request.pathname.startsWith('/functions/')));
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('CR 66 checks its own wet-layer sequence without transferring the CL 51 rule', async () => {
  const browser = await launchBrowser();
  const user = { id: '00000000-0000-4000-8000-000000000151', aud: 'authenticated' };
  const flow = await openPage(browser, ({ method, pathname }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') {
      return { json: { access_token: 'mock-access', refresh_token: 'mock-refresh', expires_in: 3600, user } };
    }
    if (method === 'GET' && pathname === '/auth/v1/user') return { json: user };
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
      return { json: pathname.endsWith('/sbuild_profiles') ? [{ full_name: 'QA', role: 'worker', active: true }] : [] };
    }
  });
  try {
    const { page } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill('guidance@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('nav [data-tab="reports"]').click();
    const catalog = page.locator('#materialReference');
    await catalog.locator(':scope > summary').click();
    await catalog.getByLabel('Документація виробника').fill('CR-66');
    const sequence = catalog.locator('[data-reference-cr66-sequence]');
    await sequence.locator('summary').click({ timeout: 1500 });
    const result = sequence.getByRole('status');
    const fresh = sequence.getByRole('radio', { name: 'Попередній шар ще свіжий' });
    await fresh.check();
    await result.getByText(/Підтвердьте підготовлену/).waitFor();
    await sequence.getByLabel('Підготовлена мінеральна основа була вологою, але не мокрою').check();
    await result.getByText(/компонентом B/).waitFor();
    await sequence.getByLabel('Суміш приготовано з компонентом B за технічним листом').check();
    await sequence.getByLabel('За проєктом і технічним листом потрібні кілька шарів CR 66').check();
    await sequence.getByRole('radio', { name: 'Попередній шар висох' }).check();
    await result.getByText(/Не наносіть наступний шар.*не дозволяє/).waitFor();
    await fresh.check();
    await result.getByText(/по свіжому.*перпендикулярно/).waitFor();
    const sheet = sequence.getByRole('link', { name: 'Український технічний лист CR 66' });
    assert.equal(await sheet.getAttribute('href'), 'https://datasheets.tdx.henkel.com/CERESIT-CR-66-uk_UA.pdf');
    assert.equal(flow.seen.some(request => request.pathname.startsWith('/functions/')), false);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('CN 69 handoff separates foot traffic from finishing and refuses unsupported layer conditions', async () => {
  const browser = await launchBrowser();
  const user = { id: '00000000-0000-4000-8000-000000000152', aud: 'authenticated' };
  const flow = await openPage(browser, ({ method, pathname }) => {
    if (method === 'POST' && pathname === '/auth/v1/token') {
      return { json: { access_token: 'mock-access', refresh_token: 'mock-refresh', expires_in: 3600, user } };
    }
    if (method === 'GET' && pathname === '/auth/v1/user') return { json: user };
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) {
      return { json: pathname.endsWith('/sbuild_profiles') ? [{ full_name: 'QA', role: 'worker', active: true }] : [] };
    }
  });
  try {
    const { page } = flow;
    await page.goto(siteOrigin + '/app.html');
    await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
    await page.locator('#email').fill('flooring@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('nav [data-tab="reports"]').click();
    const catalog = page.locator('#materialReference');
    await catalog.locator(':scope > summary').click();
    await catalog.getByLabel('Документація виробника').fill('CN-69');
    const handoff = catalog.locator('[data-reference-cn69-handoff]');
    await handoff.locator('summary').click({ timeout: 1500 });
    const status = handoff.getByRole('status');
    const thickness = handoff.getByLabel('Фактична товщина шару, мм');
    const hours = handoff.getByLabel('Повні години після укладання');
    const moisture = handoff.getByLabel('Виміряна вологість, % CM');
    await handoff.getByLabel('Умови відповідали технічному листу: 20 ± 2 °C та 55 ± 5%').check();
    await thickness.fill('10');
    await hours.fill('8');
    await handoff.getByRole('radio', { name: 'Технологічне пересування' }).check();
    await status.getByText(/Строк для пересування минув.*не є дозволом на покриття/).waitFor();
    await handoff.getByRole('radio', { name: 'Керамічна плитка' }).check();
    await status.getByText(/Ще не минуло 48 годин/).waitFor();
    await hours.fill('48');
    const ceramicRoom = handoff.getByLabel('Приміщення для облицювання плиткою');
    await status.getByText(/уточніть, чи це приміщення з високим зволоженням/).waitFor();
    await ceramicRoom.selectOption('wet-unconfirmed');
    await status.getByText(/потрібна підтверджена додаткова гідроізоляція/).waitFor();
    await ceramicRoom.selectOption('wet-confirmed');
    await status.getByText(/Строк для обраного покриття минув.*огляд/).waitFor();
    await handoff.getByRole('radio', { name: 'Покриття на водно-дисперсійному клеї' }).check();
    await hours.fill('72');
    await moisture.fill('2.01');
    await status.getByText(/не підтверджено допустиму вологість/).waitFor();
    await moisture.fill('2');
    await status.getByText(/Строк для обраного покриття минув/).waitFor();
    await thickness.fill('10.1');
    await status.getByText(/понад 2 і до 10 мм.*не екстраполюйте/).waitFor();
    assert.equal(await handoff.getByRole('link', { name: 'Український технічний лист CN 69' }).getAttribute('href'),
      'https://datasheets.tdx.henkel.com/CERESIT-CN-69-uk_UA.pdf');
    assert.equal(flow.seen.some(request => request.pathname.startsWith('/functions/')), false);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('barcode status locale changes preserve exact package identity and clear stale messages',async()=>{
 const browser=await launchBrowser(),user={id:'00000000-0000-4000-8000-000000000001',aud:'authenticated'};
 const flow=await openPage(browser,({method,pathname})=>{
  if(method==='POST'&&pathname==='/auth/v1/token')return {json:{access_token:'mock-access',refresh_token:'mock-refresh',expires_in:3600,user}};
  if(method==='GET'&&pathname==='/auth/v1/user')return {json:user};
  if(method==='GET'&&pathname.startsWith('/rest/v1/'))return {json:pathname.endsWith('/sbuild_profiles')?[{full_name:'QA',role:'worker',active:true}]:[]};
 });
 try{const {page}=flow;await page.goto(siteOrigin+'/app.html');await page.waitForFunction(()=>typeof document.querySelector('#login').onsubmit==='function');await page.locator('#email').fill('guidance@example.invalid');await page.locator('#password').fill('mock-password');await page.locator('#login button').first().click();await page.locator('nav [data-tab="reports"]').click();
 const catalog=page.locator('#materialReference');await catalog.locator(':scope > summary').click();const scan=catalog.locator('[data-reference-scan]');await scan.locator(':scope > summary').click();
 const code=scan.locator('[name=code]'),status=scan.getByRole('status'),submit=scan.locator('form button');
 await code.fill('1234567890123');await submit.click();await status.filter({hasText:'Штрихкод відсутній у довіднику.'}).waitFor();
 const locale=async code=>page.evaluate(async code=>{const {getAppLanguage}=await import('/modules/app-language.js');getAppLanguage(document).setLanguage(code);},code);
 await locale('en');await status.filter({hasText:'Barcode not found in the directory.'}).waitFor();assert.equal(await code.inputValue(),'1234567890123');
 await code.fill('4003982245694');assert.equal(await status.textContent(),'');await submit.click();const link=status.getByRole('link',{name:'Manufacturer website'});await link.waitFor();const href=await link.getAttribute('href');assert.match(await status.innerText(),/Knauf Uniflott · 5 кг/);
 await locale('ru');assert.equal(await status.getByRole('link',{name:'Страница производителя'}).getAttribute('href'),href);assert.match(await status.innerText(),/Knauf Uniflott · 5 кг/);assert.equal(await code.inputValue(),'4003982245694');
 await scan.locator('input[type=file]').setInputFiles({name:'synthetic-invalid.txt',mimeType:'text/plain',buffer:Buffer.from('synthetic')});
 await status.filter({hasText:'Выберите фото JPG, PNG или WebP до 12 МБ.'}).waitFor();assert.equal(await status.getByRole('link').count(),0);
 await locale('en');await status.filter({hasText:'Choose a JPG, PNG or WebP photo up to 12 MB.'}).waitFor();
 await code.fill('');await locale('uk');assert.equal(await status.textContent(),'');assert.ok(!flow.seen.some(request=>request.pathname.startsWith('/functions/')));flow.assertClean();
 }finally{await flow.context.close();await browser.close();}
});

test('CR 66 control labels change language without changing confirmed inputs or raw technical result',async()=>{
 const app=require('node:fs').readFileSync(require('node:path').join(__dirname,'../app.html'),'utf8');
 const start=app.indexOf('<details id="materialReference"'),end=app.indexOf('<details id="sbuildBrigadePay"',start);assert.ok(start>=0&&end>start);
 const fixture='<!doctype html><meta charset="utf-8">'+app.slice(start,end)+'<script type="module">import {mountAppLanguage} from "/modules/app-language.js";import {renderMaterialReference} from "/modules/material-reference.js";const locale=mountAppLanguage();renderMaterialReference(document.querySelector("#materialReference"));window.locale=locale;</script>';
 const browser=await launchBrowser(),flow=await openPage(browser,()=>undefined);
 try{const {page}=flow,url=siteOrigin+'/cr66-language-fixture.html';await page.route(url,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:fixture}));await page.goto(url);await page.waitForFunction(()=>!!window.locale);
 const catalog=page.locator('#materialReference');await catalog.locator(':scope > summary').click();await catalog.locator('[data-reference-search]').fill('CR-66');const details=catalog.locator('[data-reference-cr66-sequence]');await details.locator(':scope > summary').click();
 const checks=details.locator('input[type=checkbox]');for(let i=0;i<3;i++)await checks.nth(i).check();await details.locator('input[value=wet]').check();const advice=await details.getByRole('status').textContent();assert.ok(advice);const href=await details.locator('a').getAttribute('href');
 await page.evaluate(()=>window.locale.setLanguage('en'));assert.equal(await details.locator('summary').textContent(),'CR 66 coat check');assert.equal(await details.getByRole('radio',{name:'Previous coat is still fresh'}).isChecked(),true);assert.equal(await details.getByRole('link',{name:'Ukrainian CR 66 technical data sheet'}).getAttribute('href'),href);
 await page.evaluate(()=>window.locale.setLanguage('ru'));assert.equal(await details.locator('summary').textContent(),'Проверка слоёв CR 66');assert.equal(await details.getByRole('radio',{name:'Предыдущий слой ещё свежий'}).isChecked(),true);for(let i=0;i<3;i++)assert.equal(await checks.nth(i).isChecked(),true);
 assert.deepEqual(await details.locator('input[type=radio]').evaluateAll(nodes=>nodes.map(n=>n.value)),['unknown','not-started','wet','dried']);assert.equal(await details.getByRole('status').textContent(),advice);assert.equal(await details.locator('a').getAttribute('href'),href);flow.assertClean();
 }finally{await flow.context.close();await browser.close();}
});

test('CN 69 and Topcem control localization preserves selections, measurements and raw technical advice',async()=>{
 const app=require('node:fs').readFileSync(require('node:path').join(__dirname,'../app.html'),'utf8');
 const start=app.indexOf('<details id="materialReference"'),end=app.indexOf('<details id="sbuildBrigadePay"',start);assert.ok(start>=0&&end>start);
 const fixture='<!doctype html><meta charset="utf-8">'+app.slice(start,end)+'<script type="module">import {mountAppLanguage} from "/modules/app-language.js";import {renderMaterialReference} from "/modules/material-reference.js";const locale=mountAppLanguage();renderMaterialReference(document.querySelector("#materialReference"));window.locale=locale;</script>';
 const browser=await launchBrowser(),flow=await openPage(browser,()=>undefined);
 try{const {page}=flow,url=siteOrigin+'/cn69-topcem-language-fixture.html';await page.route(url,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:fixture}));await page.goto(url);await page.waitForFunction(()=>!!window.locale);
 const root=page.locator('#materialReference');await root.locator(':scope > summary').click();const cn=root.locator('[data-reference-cn69-handoff]');await cn.locator(':scope > summary').click();
 await cn.locator('input[type=checkbox]').check();const cnNumbers=cn.locator('input[type=number]');for(const [i,v] of ['5','48','2'].entries())await cnNumbers.nth(i).fill(v);await cn.locator('input[value=ceramic]').check();const room=cn.locator('select');await room.selectOption('wet-confirmed');
 const cnAdvice=await cn.getByRole('status').textContent(),cnHref=await cn.locator('a').getAttribute('href'),ids=await room.locator('option').evaluateAll(n=>n.map(x=>x.value));
 const top=root.locator('[data-i18n="manufacturerDocs.topcem.heading"]').locator('..');await top.locator('..').locator(':scope > summary').click();await top.locator(':scope > summary').click();const checks=top.locator('input[type=checkbox]');for(let i=0;i<3;i++)await checks.nth(i).check();await top.locator('input[type=number]').fill('20');const topAdvice=await top.getByRole('status').textContent(),topHref=await top.locator('a').getAttribute('href');
 const dry=root.locator('[data-i18n="manufacturerDocs.drylining.heading"]').first(),screed=root.locator('[data-i18n="manufacturerDocs.screed.heading"]').first();const rawDry=await dry.locator('..').locator('ol').textContent(),rawScreed=await screed.locator('..').locator('ul').textContent();
 await page.evaluate(()=>window.locale.setLanguage('en'));assert.equal(await cn.locator('summary').textContent(),'CN 69: when to proceed to the next stage');assert.equal(await cn.getByRole('radio',{name:'Ceramic tiles'}).isChecked(),true);assert.equal(await room.locator('option:checked').textContent(),'Wet room: additional waterproofing confirmed');assert.equal(await top.locator(':scope > summary').textContent(),'Unbonded Topcem Pronto screed over pipes');assert.equal(await dry.textContent(),'Pre-installation check sequence');assert.equal(await screed.textContent(),'Screed and reinforcement layout checks');
 await page.evaluate(()=>window.locale.setLanguage('ru'));assert.equal(await cn.locator('summary').textContent(),'CN 69: когда переходить к следующему этапу');assert.equal(await room.inputValue(),'wet-confirmed');assert.deepEqual(await room.locator('option').evaluateAll(n=>n.map(x=>x.value)),ids);for(const [i,v] of ['5','48','2'].entries())assert.equal(await cnNumbers.nth(i).inputValue(),v);for(let i=0;i<3;i++)assert.equal(await checks.nth(i).isChecked(),true);assert.equal(await top.locator('input[type=number]').inputValue(),'20');assert.equal(await cn.getByRole('status').textContent(),cnAdvice);assert.equal(await top.getByRole('status').textContent(),topAdvice);assert.equal(await cn.locator('a').getAttribute('href'),cnHref);assert.equal(await top.locator('a').getAttribute('href'),topHref);assert.equal(await dry.locator('..').locator('ol').textContent(),rawDry);assert.equal(await screed.locator('..').locator('ul').textContent(),rawScreed);flow.assertClean();
 }finally{await flow.context.close();await browser.close();}
});
