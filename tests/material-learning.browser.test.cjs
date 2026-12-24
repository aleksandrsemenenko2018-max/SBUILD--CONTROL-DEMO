const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { test } = require('node:test');
const { launchBrowser } = require('./browser-fixture.cjs');

test('searches material cards and reviews a lesson with a manufacturer source', async () => {
  const browser = await launchBrowser();
  const context = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const origin = 'http://learning.example.invalid';
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === '/') return route.fulfill({
        contentType: 'text/html',
        body: '<main id="learning"></main><script type="module">import { mountMaterialLearning } from "/modules/material-learning.js"; mountMaterialLearning(document.querySelector("main"));</script>',
      });
      if (!/^\/modules\/[\w-]+\.js$/u.test(url.pathname)) return route.abort();
      return route.fulfill({
        contentType: 'text/javascript',
        body: await readFile(path.resolve(__dirname, '..', '.' + url.pathname)),
      });
    });
    const page = await context.newPage();
    await page.goto(origin);
    const search = page.getByRole('searchbox');
    await search.fill('неіснуючий матеріал');
    assert.equal(await page.getByRole('status').first().textContent(), 'Карток за цим запитом немає.');
    await search.fill('CL51');
    await page.getByText('Ceresit CL 51 Express', { exact: false }).first().click();
    const source = page.getByRole('link', { name: 'Технічний лист виробника' });
    assert.equal(await source.getAttribute('href'), 'https://datasheets.tdx.henkel.com/CERESIT-CL-51-uk_UA.pdf');
    await page.getByText('Гідроізоляція під облицювання', { exact: true }).click();
    await page.getByRole('radio', { name: 'Для басейну' }).check();
    await page.getByRole('button', { name: 'Перевірити відповідь' }).click();
    assert.match(await page.getByRole('status').filter({ hasText: 'Спробуйте ще раз' }).textContent(), /крім басейнів/);
    await page.getByRole('radio', { name: 'Під облицювання у вологому приміщенні' }).check();
    await page.getByRole('button', { name: 'Перевірити відповідь' }).click();
    assert.match(await page.getByRole('status').filter({ hasText: 'Правильно' }).textContent(), /крім басейнів/);
    assert.equal(await page.getByRole('link', { name: 'Джерело виробника' }).getAttribute('href'),
      'https://datasheets.tdx.henkel.com/CERESIT-CL-51-uk_UA.pdf');
  } finally {
    await context.close();
    await browser.close();
  }
});

test('learning chrome locale switches without translating the lesson or losing choice/source',async()=>{
 const browser=await launchBrowser(),context=await browser.newContext({serviceWorkers:'block'});
 try{const origin='http://learning.example.invalid';await context.route('**/*',async route=>{const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<main></main><script type="module">import {mountAppLanguage} from "/modules/app-language.js"; import {mountMaterialLearning} from "/modules/material-learning.js"; const lang=mountAppLanguage({document,storage:null}); window.setLocale=code=>lang.setLanguage(code); mountMaterialLearning(document.querySelector("main"));</script>'});if(!/^\/modules\/[\w-]+\.js$/u.test(url.pathname))return route.abort();return route.fulfill({contentType:'text/javascript',body:await readFile(path.resolve(__dirname,'..','.'+url.pathname))});});
 const page=await context.newPage();await page.goto(origin);const search=page.getByRole('searchbox');await search.fill('CL51');
 await page.getByText('Гідроізоляція під облицювання',{exact:true}).click();const choice=page.getByRole('radio',{name:'Під облицювання у вологому приміщенні'});await choice.check();
 await page.evaluate(()=>window.setLocale('en'));await page.getByText('Cards found — 1',{exact:true}).waitFor();assert.equal(await search.inputValue(),'CL51');assert.equal(await choice.isChecked(),true);
 const lesson=page.locator('details').filter({has:choice});await lesson.getByRole('button',{name:'Check answer'}).click();await lesson.getByRole('status').getByText('Correct.',{exact:true}).waitFor();
 const raw=await lesson.getByRole('status').textContent();assert.match(raw,/крім басейнів/);const link=lesson.getByRole('link',{name:'Manufacturer source'});assert.equal(await link.getAttribute('href'),'https://datasheets.tdx.henkel.com/CERESIT-CL-51-uk_UA.pdf');
 await page.evaluate(()=>window.setLocale('ru'));await lesson.getByRole('status').getByText('Правильно.',{exact:true}).waitFor();assert.equal(await choice.isChecked(),true);assert.match(await lesson.getByRole('status').textContent(),/крім басейнів/);assert.equal(await lesson.getByRole('link',{name:'Источник производителя'}).getAttribute('href'),'https://datasheets.tdx.henkel.com/CERESIT-CL-51-uk_UA.pdf');
 }finally{await context.close();await browser.close();}
});
