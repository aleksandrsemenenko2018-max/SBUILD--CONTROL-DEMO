const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

const fixture = `<!doctype html><html lang="uk"><meta charset="utf-8">
<form id="outer"><section id="catalog"></section></form>
<script type="module">
import { mountWorkCatalog } from '/modules/work-catalog-ui.js';
let scope = { actor:'worker',projectId:'project-a',zoneId:'room-a' };
window.applied = [];
window.outerSubmits = 0;
document.getElementById('outer').onsubmit = event => { event.preventDefault(); window.outerSubmits++; };
import { mountAppLanguage } from '/modules/app-language.js';
const language = mountAppLanguage({document,storage:null});
window.setCatalogLanguage = code => language.setLanguage(code);
const catalog = mountWorkCatalog({ panel:document.getElementById('catalog'),getScope:()=>scope,
  onApply:data=>window.applied.push(data) });
window.switchZone = zoneId => { scope={...scope,zoneId}; catalog.sync(); };
</script>`;

async function withCatalog(run) {
  const browser = await launchBrowser();
  const flow = await openPage(browser, () => undefined);
  try {
    const { page } = flow;
    await page.route(siteOrigin + '/work-catalog-test.html', route => route.fulfill({
      contentType:'text/html; charset=utf-8',body:fixture,
    }));
    await page.goto(siteOrigin + '/work-catalog-test.html');
    await page.getByLabel('Пошук роботи').waitFor();
    await run(page);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
}

test('Ukrainian specialty and work search keeps inspection steps separate from catalog operations', async () => {
  await withCatalog(async page => {
    assert.equal(await page.getByRole('heading',{name:'Штукатурні роботи',exact:true}).count(),1);
    await page.getByLabel('Спеціальність').selectOption('electrical');
    assert.equal(await page.getByRole('heading',{name:'Штукатурні роботи',exact:true}).count(),0);
    await page.getByLabel('Пошук роботи').fill('МОНТАЖ електрощит');
    const panelWork = page.locator('article').filter({ hasText:'Монтаж електрощитів' });
    await panelWork.getByRole('heading',{name:'Монтаж електрощитів',exact:true}).waitFor();
    await panelWork.getByText('Окремі роботи в довіднику').waitFor();
    await panelWork.getByText('Облік автоматів за штуками або полюсами',{exact:true}).waitFor();
    await panelWork.getByText('Контроль якості',{exact:true}).click();
    await panelWork.getByText('Перевірити затверджену схему',{exact:true}).waitFor();
    await page.getByLabel('Пошук роботи').fill('Невідома позиція');
    await page.getByText('Робіт за цим запитом не знайдено.').waitFor();
    assert.equal(await page.locator('article').count(),0);
    assert.deepEqual(await page.evaluate(() => window.applied),[]);
    await page.getByLabel('Пошук роботи').fill('Маркування груп щита');
    const operation = page.locator('article').filter({ hasText:'Маркування груп щита' });
    const amount = operation.getByLabel('Обсяг, шт');
    await amount.fill('0');
    await operation.getByRole('button', { name:'Перенести операцію в чернетку' }).click();
    await operation.getByText('Введіть додатну цілу кількість.').waitFor();
    await amount.fill('4');
    await amount.press('Enter');
    assert.equal(await page.evaluate(() => window.outerSubmits),0);
    await operation.getByRole('button', { name:'Перенести операцію в чернетку' }).click();
    assert.deepEqual(await page.evaluate(() => window.applied),[{
      actor:'worker', projectId:'project-a', zoneId:'room-a', description:'Маркування груп щита', unit:'шт', quantity:4,
    }]);
    await page.getByLabel('Спеціальність').selectOption('plaster');
    await page.getByLabel('Пошук роботи').fill('Нанесення штукатурного шару');
    const coat = page.locator('article').filter({ hasText:'Нанесення штукатурного шару' });
    await coat.getByLabel('Обсяг, м²').fill('2,345');
    await coat.getByRole('button', { name:'Перенести операцію в чернетку' }).click();
    assert.deepEqual(await page.evaluate(() => window.applied.at(-1)),{
      actor:'worker', projectId:'project-a', zoneId:'room-a', description:'Нанесення штукатурного шару', unit:'м²', quantity:2.345,
    });
  });
});

test('breaker preview distinguishes devices and poles, refuses invalid rows, and applies only explicitly in the active zone', async () => {
  await withCatalog(async page => {
    const counter = page.locator('[data-breaker-counter]');
    await counter.locator('summary').click();
    const mode = counter.getByLabel('Спосіб підрахунку');
    const calculate = counter.getByRole('button',{name:'Порахувати автомати'});
    const apply = counter.getByRole('button',{name:'Перенести кількість у чернетку'});
    const first = counter.getByRole('group',{name:'Група 1'});
    const amount = first.getByLabel('Кількість автоматів');
    assert.equal(await apply.isDisabled(),true);
    await mode.selectOption('devices');
    await amount.fill('3');
    await amount.press('Enter');
    assert.equal(await page.evaluate(() => window.outerSubmits),0);
    await calculate.click();
    await counter.getByText('3 шт · автоматів: 3',{exact:true}).waitFor();
    assert.deepEqual(await page.evaluate(() => window.applied),[]);

    await mode.selectOption('poles');
    assert.equal(await apply.isDisabled(),true);
    await calculate.click();
    await counter.getByRole('status').getByText(/введіть додатні цілі значення/).waitFor();
    await first.getByLabel('Полюсів в одному автоматі').fill('2');
    await counter.getByRole('button',{name:'Додати групу автоматів'}).click();
    const second = counter.getByRole('group',{name:'Група 2'});
    await second.getByLabel('Кількість автоматів').fill('2');
    await second.getByLabel('Полюсів в одному автоматі').fill('3');
    await calculate.click();
    await counter.getByText('Полюсів: 12 · автоматів: 5',{exact:true}).waitFor();
    assert.deepEqual(await page.evaluate(() => window.applied),[]);
    await page.evaluate(() => window.switchZone('room-b'));
    assert.equal(await apply.isDisabled(),true);
    await calculate.click();
    await apply.click();
    await counter.getByRole('status').getByText(/Звіт ще не надіслано/).waitFor();
    assert.deepEqual(await page.evaluate(() => window.applied), [{
      actor:'worker',projectId:'project-a',zoneId:'room-b',
      description:'Облік автоматів за полюсами',quantity:12,unit:'полюс',
    }]);
    assert.equal(await apply.isDisabled(),true);
  });
});

test('catalog amounts follow the report zone and stay available when returning to it', async()=>{
  await withCatalog(async page=>{
    await page.getByLabel('Пошук роботи').fill('Маркування груп щита');
    const operation=page.locator('article').filter({hasText:'Маркування груп щита'});
    const amount=operation.getByLabel('Обсяг, шт');
    const transfer=operation.getByRole('button',{name:'Перенести операцію в чернетку'});
    await amount.fill('4');
    await page.evaluate(()=>window.switchZone('room-b'));
    await transfer.click();
    assert.deepEqual(await page.evaluate(()=>window.applied),[]);
    assert.equal(await amount.inputValue(),'');
    await amount.fill('2');
    await transfer.click();
    await page.evaluate(()=>window.switchZone('room-a'));
    assert.equal(await amount.inputValue(),'4');
    await transfer.click();
    assert.deepEqual(await page.evaluate(()=>window.applied),[
      {actor:'worker',projectId:'project-a',zoneId:'room-b',description:'Маркування груп щита',unit:'шт',quantity:2},
      {actor:'worker',projectId:'project-a',zoneId:'room-a',description:'Маркування груп щита',unit:'шт',quantity:4},
    ]);
    assert.equal(await page.evaluate(()=>window.outerSubmits),0);
  });
});

test('catalog UI locale switches in place while preserving work payloads and breaker draft', async()=>{
  await withCatalog(async page=>{
    const search=page.locator('[data-work-search]');
    await search.fill('Маркування груп щита');
    const article=page.locator('article').filter({hasText:'Маркування груп щита'});
    const amount=article.locator('input');
    await amount.fill('0');
    await article.getByRole('button',{name:'Перенести операцію в чернетку'}).click();
    await page.evaluate(()=>window.setCatalogLanguage('en'));
    await article.getByText('Enter a positive integer quantity.').waitFor();
    assert.equal(await search.inputValue(),'Маркування груп щита');
    assert.equal(await amount.inputValue(),'0');
    await amount.fill('4');
    await article.getByRole('button',{name:'Transfer operation to draft'}).click();
    assert.equal((await page.evaluate(()=>window.applied.at(-1))).description,'Маркування груп щита');
    const counter=page.locator('[data-breaker-counter]');
    await counter.locator('summary').click();
    await counter.locator('[data-breaker-mode]').selectOption('devices');
    const qty=counter.getByLabel('Number of breakers');
    await qty.fill('3');
    await counter.locator('[data-breaker-calculate]').click();
    await counter.getByText('3 pcs · breakers: 3',{exact:true}).waitFor();
    await page.evaluate(()=>window.setCatalogLanguage('ru'));
    await counter.getByText('3 шт · автоматов: 3',{exact:true}).waitFor();
    assert.equal(await counter.getByLabel('Количество автоматов').inputValue(),'3');
    assert.equal(await counter.locator('[data-breaker-mode]').inputValue(),'devices');
    await counter.locator('[data-breaker-apply]').click();
    assert.deepEqual(await page.evaluate(()=>window.applied.at(-1)),{actor:'worker',projectId:'project-a',zoneId:'room-a',description:'Облік автоматів за штуками',quantity:3,unit:'шт'});
    await page.evaluate(()=>window.setCatalogLanguage('uk'));
    await counter.getByText('Кількість перенесено в чернетку. Звіт ще не надіслано.').waitFor();
    assert.equal(await page.evaluate(()=>window.outerSubmits),0);
  });
});
