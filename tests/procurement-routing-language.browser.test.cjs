const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { launchBrowser } = require('./browser-fixture.cjs');

test('material handoff settings preserve the selected recipient while labels and verified save status switch languages', async () => {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    const origin = 'https://mock-routing.invalid';
    await page.route(origin + '/**', route => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/') return route.fulfill({contentType:'text/html',body:'<!doctype html><main></main>'});
      return readFile(join(__dirname,'..',path.slice(1))).then(body => route.fulfill({contentType:'text/javascript',body}));
    });
    await page.goto(origin);
    await page.evaluate(async () => {
      const { mountAppLanguage } = await import('/modules/app-language.js');
      const { mountProcurementRouting } = await import('/modules/procurement-routing-ui.js');
      window.language = mountAppLanguage(document);
      window.calls = [];
      let selected = null;
      const sb = {
        from(name) {
          return { select(){return this;}, eq(){return this;}, order(){return this;}, in(){return this;},
            async maybeSingle(){return {data:selected ? {manager_id:selected} : null};},
            then(done){return Promise.resolve({data:[]}).then(done);} };
        },
        async rpc(name,args){
          if(name==='sbuild_material_request_manager_roster')return {data:[{user_id:'recipient',full_name:'Людина QA'}]};
          if(name==='sbuild_set_material_request_manager'){window.calls.push(args);selected=args.p_manager_id;return {data:true};}
          return {data:[]};
        }
      };
      const view=mountProcurementRouting(sb,document.querySelector('main'),()=>({actor:'owner',role:'owner',project:'project'}));
      await view.refresh();
    });
    const select=page.locator('main form select').first();
    const save=page.locator('main form button').first();
    const status=page.locator('main > [role=status]').first();
    await select.selectOption('recipient');
    await page.evaluate(()=>window.language.setLanguage('ru'));
    assert.match(await page.locator('main h3').first().textContent(), /Передача согласованных заявок/);
    assert.equal(await select.inputValue(),'recipient');
    assert.equal(await select.locator('option:checked').textContent(),'Людина QA');
    await page.evaluate(()=>window.language.setLanguage('en'));
    assert.equal(await save.textContent(),'Save settings');
    assert.equal(await select.inputValue(),'recipient');
    assert.deepEqual(await page.evaluate(()=>window.calls),[]);
    await save.click();
    await page.waitForFunction(() => document.querySelector('main > [role=status]').textContent === 'Settings saved.');
    assert.deepEqual(await page.evaluate(()=>window.calls),[{p_project_id:'project',p_manager_id:'recipient'}]);
    await page.evaluate(()=>window.language.setLanguage('uk'));
    assert.equal(await status.textContent(),'Налаштування збережено.');
    assert.equal(await select.inputValue(),'recipient');
  } finally { await browser.close(); }
});
