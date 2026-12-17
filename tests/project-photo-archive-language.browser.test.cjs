const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('the private photo archive translates controls, stages and failures without reloading its period', async () => {
  const app = await readFile(join(__dirname,'../app.html'),'utf8');
  const markup = app.match(/<details id="projectPhotoArchive" hidden>[\s\S]+?<\/details>/)?.[0];
  assert.ok(markup);
  const browser = await launchBrowser();
  const flow = await openPage(browser, () => { throw Error('No real backend request expected'); });
  try {
    const { page } = flow;
    const url = siteOrigin + '/qa-photo-archive.html';
    await page.route(url, route => route.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html>'+
      '<select data-app-language><option value="uk">UA</option><option value="ru">RU</option><option value="en">EN</option></select>'+markup}));
    await page.goto(url);
    await page.evaluate(async () => {
      const { mountAppLanguage } = await import('/modules/app-language.js');
      const { mountProjectPhotoArchive } = await import('/modules/project-photo-archive.js');
      mountAppLanguage({storage:null});
      const panel = document.querySelector('#projectPhotoArchive');
      window.archiveReads = [];
      window.archivePhotoAttempts = [];
      const sb = {async rpc(name, params, options) {
        window.archiveReads.push({name,params,options});
        if (window.archiveReads.length === 1) return {data:[{id:'test-photo',report_id:'test-report',
          storage_path:'test-site/test-report/test.jpg',created_at:'2026-06-01T10:00:00Z',stage:'hidden_recheck'}]};
        if (window.archiveReads.length === 2) return {error:{message:'Unavailable'}};
        return {data:[]};
      }};
      mountProjectPhotoArchive({sb,panel,getScope:()=>({actor:'test-owner',project:'test-site'}),openPhoto:async path=>{
        window.archivePhotoAttempts.push(path);
        throw Error('Unavailable');
      }}).reset();
      panel.open = true;
    });
    const language = page.locator('[data-app-language]');
    const start = page.locator('[name=start]');
    const end = page.locator('[name=end]');
    const status = page.getByRole('status');
    await start.fill('2026-06-01'); await end.fill('2026-06-07');
    await language.selectOption('en');
    const show = page.getByRole('button',{name:'Show photos',exact:true});
    assert.equal(await show.count(),1);
    await show.click();
    const row = page.getByRole('listitem');
    await row.filter({hasText:'Follow-up photo by the next specialist'}).waitFor();
    await page.getByRole('button',{name:'Open photo',exact:true}).click();
    await status.filter({hasText:'Photo unavailable.'}).waitFor();
    await language.selectOption('ru');
    await status.filter({hasText:'Фото недоступно.'}).waitFor();
    assert.match(await row.innerText(),/Повторное фото следующего специалиста/);
    assert.equal(await start.inputValue(),'2026-06-01');
    assert.equal(await end.inputValue(),'2026-06-07');
    assert.equal(await page.evaluate(()=>window.archiveReads.length),1);
    assert.deepEqual(await page.evaluate(()=>window.archivePhotoAttempts),['test-site/test-report/test.jpg']);
    const showRu = page.getByRole('button',{name:'Показать фото',exact:true});
    await showRu.click();
    await status.filter({hasText:'Не удалось загрузить фотоархив.'}).waitFor();
    await showRu.click();
    await status.filter({hasText:'За этот период фотографий нет.'}).waitFor();
    assert.deepEqual((await page.evaluate(()=>window.archiveReads)).map(({name,params,options})=>
      [name,params.p_project_id,params.p_start,params.p_end,options.get]),Array(3).fill(
      ['sbuild_private_project_photo_archive','test-site','2026-06-01','2026-06-07',true]));
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});
