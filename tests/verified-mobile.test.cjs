const {test} = require('node:test');
const assert = require('node:assert/strict');
const {join} = require('node:path');
const {launchBrowser,openPage,siteOrigin} = require('./browser-fixture.cjs');

test('touch drawing viewport and customer estimate popup stay at device width',async t=>{
  const browser = await launchBrowser();
  t.after(()=>browser.close());
  const user = {id:'00000000-0000-4000-8000-000000000001',aud:'authenticated'};
  const flow = await openPage(browser,({method,pathname})=>{
    if(pathname==='/auth/v1/token') return {json:{access_token:'mock',refresh_token:'mock',expires_in:3600,user}};
    if(pathname==='/auth/v1/user') return {json:user};
    if(method==='GET' && pathname.startsWith('/rest/v1/')) return {json:pathname.endsWith('/sbuild_profiles')
      ? [{full_name:'Local',role:'owner',active:true}] : []};
  },{viewport:{width:320,height:740},screen:{width:320,height:740},hasTouch:true,isMobile:true});
  const {page} = flow;
  await page.goto(siteOrigin+'/app.html');
  await page.waitForFunction(()=>typeof document.querySelector('#login').onsubmit==='function');
  await page.locator('#email').fill('local@example.invalid');
  await page.locator('#password').fill('synthetic-only');
  await page.locator('#login button').first().tap();
  await page.locator('#navMenu').tap();
  await page.locator('[data-tab="drawings"]:visible').first().tap();
  await page.getByText('Креслення та перегляд PDF',{exact:true}).tap();
  await page.locator('#pdf').setInputFiles(join(__dirname,'fixtures/graphic-plan.pdf'));
  await page.locator('#openPdf').tap();
  await page.locator('#pdfMeasure summary').tap();
  await page.locator('#drawingPagePreview svg').waitFor();
  await page.locator('#pdfMeasure [name=zoom]').selectOption('2');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320);
  assert.ok(await page.locator('#drawingPagePreview').evaluate(root=>{
    const scroll = [...root.querySelectorAll('div')].find(el=>el.scrollWidth>el.clientWidth);
    if (!scroll) return false;
    scroll.scrollLeft = scroll.scrollWidth;
    const canvas = root.querySelector('canvas').getBoundingClientRect();
    const svg = root.querySelector('svg').getBoundingClientRect();
    return scroll.scrollLeft>0 && Math.abs(canvas.right-svg.right)<1 && Math.abs(canvas.right-scroll.getBoundingClientRect().right)<1;
  }));

  await page.getByText('Попередній кошторис із PDF',{exact:true}).tap();
  await page.locator('#addPdfEstimateRow').tap();
  for (const [name,value] of [['Назва','Підготовка стін'],['Обсяг','9'],['Одиниця','м²'],
    ['Розцінка замовника','123'],['Розцінка виконавця','654321']]) {
    await page.getByLabel(name+' · 1',{exact:true}).fill(value);
  }
  await page.getByLabel('Погодити позицію · 1').check();
  const [popup] = await Promise.all([page.waitForEvent('popup'),page.locator('#printPdfCustomerEstimate').tap()]);
  await popup.locator('table[data-estimate-print-evidence]').waitFor();
  const body = await popup.locator('body').innerText();
  assert.match(body,/Підготовка стін/);
  assert.match(body,/1107/);
  assert.doesNotMatch(body,/654321|Розцінка виконавця/);
  await popup.waitForFunction(()=>innerWidth===320);
  assert.ok(await popup.evaluate(()=>{
    const table = document.querySelector('table[data-estimate-print-evidence]');
    table.scrollLeft = table.scrollWidth;
    const last = table.querySelector('th:last-child').getBoundingClientRect();
    return document.documentElement.scrollWidth===320 && visualViewport.scale===1 &&
      table.scrollLeft>0 && last.right<=320 && last.left>=0;
  }));
  await popup.emulateMedia({media:'print'});
  assert.equal(await popup.locator('table').first().evaluate(el=>getComputedStyle(el).display),'table');
  flow.assertClean();
  t.diagnostic('320 CSS px, 200% drawing scroll, unscaled estimate preview, internal rate omitted, print layout retained');
});
