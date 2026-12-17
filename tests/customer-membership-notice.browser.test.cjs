const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('a stalled customer project feed can be refreshed without claiming the cabinet is empty', async () => {
  const browser = await launchBrowser();
  const flow = await openPage(browser, () => undefined);
  try {
    const { page } = flow;
    const url = siteOrigin + '/customer-membership-test.html';
    await page.route(url, route => route.fulfill({
      contentType:'text/html; charset=utf-8',
      body:`<!doctype html><html lang="uk"><section>
        <select></select><button data-customer-refresh>Оновити</button><p role="status"></p>
        <div data-customer-reports></div><details data-customer-archive><div data-archive-photos></div></details>
        <details data-customer-requests hidden><form><input name="subject"><textarea name="body"></textarea>
        <button type="submit">Подати</button></form><p role="status"></p><ol></ol></details>
        </section><script type="module">
        import {mountCustomerCabinet} from '/modules/customer-cabinet.js';
        window.down=true;
        const db={rpc: name => name==='sbuild_customer_visible_projects' && window.down
          ? new Promise(resolve => {window.releaseStaleMembership=resolve;}) : Promise.resolve({data:[]})};
        await mountCustomerCabinet({db,panel:document.querySelector('section'),getActor:()=> 'synthetic-client',membershipTimeoutMs:50}).open();
        </script>`,
    }));
    await page.goto(url);
    const notice=page.getByText('Не вдалося перевірити частину об’єктів. Спробуйте оновити.', {exact:true});
    const empty=page.getByText('Немає доступних об’єктів.',{exact:true});
    await notice.waitFor();
    assert.equal(await empty.count(),0);
    await page.evaluate(() => {window.down=false;});
    await page.getByRole('button',{name:'Оновити'}).click();
    await empty.waitFor();
    assert.equal(await notice.count(),0);
    await page.evaluate(async () => {
      window.releaseStaleMembership({data:[{project_id:'other',name:'Запізнілий об’єкт'}]});
      await new Promise(requestAnimationFrame);
    });
    assert.equal(await page.getByText('Запізнілий об’єкт').count(),0);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('authorized customer sees a hidden-photo read failure separately from reports', async () => {
  const browser = await launchBrowser();
  const flow = await openPage(browser, () => undefined);
  try {
    const { page } = flow;
    const url = siteOrigin + '/customer-archive-test.html';
    await page.route(url, route => route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: `<!doctype html><html lang="uk"><section>
        <select aria-label="Об’єкт"></select><button data-customer-refresh>Оновити</button><p role="status"></p>
        <div data-customer-reports></div><details data-customer-archive><div data-archive-photos></div></details>
        <details data-customer-requests hidden><form><input name="subject"><textarea name="body"></textarea>
        <button type="submit">Подати</button></form><p role="status"></p><ol></ol></details>
        </section><script type="module">
        import {mountCustomerCabinet} from '/modules/customer-cabinet.js';
        const a={project_id:'a',name:'Клієнтський об’єкт'}, b={project_id:'b',name:'Лише звіти'};
        const db={rpc: async (name, fields) => {
          if(name==='sbuild_customer_visible_projects') return {data:[a,b]};
          if(name==='sbuild_customer_hidden_work_projects') return {data:[a]};
          if(name==='sbuild_customer_hidden_work_archive') return {error:{message:'synthetic read failure'}};
          return {data:[]};
        }};
        await mountCustomerCabinet({db,panel:document.querySelector('section'),getActor:()=> 'synthetic-client'}).open();
        </script>`,
    }));
    await page.goto(url);
    const warning = page.getByText('Архів прихованих робіт не вдалося завантажити. Спробуйте оновити.', { exact: true });
    await warning.waitFor({ timeout: 1500 });
    await page.getByText('Для цього об’єкта немає доступних звітів.', { exact: true }).waitFor();
    assert.equal(await page.locator('[data-customer-archive]').isVisible(), false);
    await page.getByLabel('Об’єкт').selectOption('b');
    await warning.waitFor({ state: 'hidden' });
    await page.getByText('Для цього об’єкта немає доступних звітів.', { exact: true }).waitFor();
    assert.equal(await warning.count(), 0);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('authorized customer can read valid weekly reports when one separate snapshot is malformed', async () => {
  const browser = await launchBrowser();
  const flow = await openPage(browser, () => undefined);
  try {
    const {page}=flow;
    const url=siteOrigin+'/customer-partial-reports-test.html';
    await page.route(url, route=>route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><html lang="uk"><section>
      <select></select><button data-customer-refresh>Оновити</button><p role="status"></p>
      <div data-customer-reports></div><details data-customer-archive><div data-archive-photos></div></details>
      <details data-customer-requests hidden><form><input name="subject"><textarea name="body"></textarea>
      <button type="submit">Подати</button></form><p role="status"></p><ol></ol></details>
      </section><script type="module">
      import {mountCustomerCabinet} from '/modules/customer-cabinet.js';
      const db={rpc:async name=>{
        if(name==='sbuild_customer_visible_projects')return {data:[{project_id:'a',name:'Синтетичний об’єкт'}]};
        if(name==='sbuild_customer_report_snapshots')return {data:[
          {week_start:'2026-11-23',report:{project:'Синтетичний об’єкт',period:{start:'2026-11-23',end:'2026-11-29'},groups:[
            ['Кімната',[{date:'2026-11-23',description:'Перевірений рядок',quantity:'5',unit:'м²',subtotal:2500}]]
          ]}},
          {week_start:'2026-11-30',report:{project:'Синтетичний об’єкт',period:{start:'2026-11-30',end:'2026-12-06'},groups:[
            ['Кімната',[{date:'2026-12-01',description:'Пошкоджений рядок',quantity:'5',unit:'м²',subtotal:'invalid'}]]
          ]}}
        ]};
        return {data:[]};
      }};
      await mountCustomerCabinet({db,panel:document.querySelector('section'),getActor:()=> 'synthetic-client'}).open();
      </script>`}));
    await page.goto(url);
    const result=page.locator('[data-customer-reports]');
    await result.locator('summary').getByText('2026-11-23 — 2026-11-29',{exact:true}).click({timeout:3000});
    await result.getByText('Перевірений рядок',{exact:true}).waitFor();
    assert.equal(await result.getByText('Пошкоджений рядок',{exact:true}).count(),0);
    await page.getByText('Частину звітів не вдалося перевірити. Спробуйте оновити.',{exact:true}).waitFor();
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('refresh never replaces the chosen report project without explicit customer selection',async()=>{
  const browser=await launchBrowser();
  const flow=await openPage(browser,()=>{throw Error('No backend request expected');});
  try {
    const {page}=flow;
    const url=siteOrigin+'/qa-customer-project-choice.html';
    await page.route(url,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><main>
      <select aria-label="Об’єкт"></select><button data-customer-refresh>Оновити</button><p role="status"></p>
      <div data-customer-reports></div><details data-customer-archive><div data-archive-photos></div></details>
      <details data-customer-requests hidden><form><input name="subject"><textarea name="body"></textarea>
      <button type="submit">Подати</button></form><p role="status"></p><ol></ol></details></main>`}));
    await page.goto(url);
    await page.evaluate(async()=>{
      const {mountCustomerCabinet}=await import('/modules/customer-cabinet.js');
      const names={a:'Об’єкт А',b:'Об’єкт Б'};
      const start='2026-11-23',end='2026-11-29';
      globalThis.reportReads=[];
      globalThis.available=['a','b'];
      const db={rpc:async(name,args)=>{
        if(name==='sbuild_customer_visible_projects') return {data:globalThis.available.map(id=>({project_id:id,name:names[id]}))};
        if(name==='sbuild_customer_report_snapshots'){
          const id=args.p_project_id;
          globalThis.reportReads.push(id);
          return {data:[{week_start:start,report:{project:names[id],period:{start,end},groups:[
            ['Кімната',[{date:start,description:'Дані '+names[id],quantity:'5',unit:'м²',subtotal:2500}]]
          ]}}]};
        }
        return {data:[]};
      }};
      await mountCustomerCabinet({db,panel:document.querySelector('main'),getActor:()=> 'synthetic-client'}).open();
    });
    const select=page.getByRole('combobox',{name:'Об’єкт'}), result=page.locator('[data-customer-reports]');
    await result.locator('details > summary').filter({hasText:'2026-11-23 — 2026-11-29'}).waitFor();
    assert.equal(await select.inputValue(),'a');
    await page.evaluate(()=>{globalThis.available=['b'];});
    const refresh=page.getByRole('button',{name:'Оновити'});
    await refresh.click();
    await select.locator('option[value=b]').waitFor({state:'attached'});
    assert.equal(await select.inputValue(),'');
    assert.equal(await result.locator('details').count(),0);
    assert.deepEqual(await page.evaluate(()=>globalThis.reportReads),['a']);
    await page.getByText('Попередній об’єкт не підтверджено. Оберіть доступний об’єкт.',{exact:true}).waitFor();
    await refresh.click();
    await select.locator('option[value=b]').waitFor({state:'attached'});
    assert.equal(await select.inputValue(),'');
    assert.deepEqual(await page.evaluate(()=>globalThis.reportReads),['a']);
    await select.selectOption('b');
    await result.locator('details > summary').filter({hasText:'2026-11-23 — 2026-11-29'}).click();
    await result.getByText('Дані Об’єкт Б',{exact:true}).waitFor();
    assert.deepEqual(await page.evaluate(()=>globalThis.reportReads),['a','b']);
    flow.assertClean();
  } finally {await flow.context.close();await browser.close();}
});

test('stalled customer report and archive reads time out independently after project membership succeeds', async()=>{
  const browser=await launchBrowser();
  const flow=await openPage(browser,()=>{throw Error('No backend request expected');});
  try {
    const {page}=flow;
    const url=siteOrigin+'/qa-customer-content-timeout.html';
    await page.route(url,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><main>
      <select aria-label="Об’єкт"></select><button data-customer-refresh>Оновити</button><p role="status"></p>
      <div data-customer-reports></div><details data-customer-archive><div data-archive-photos></div></details>
      <details data-customer-requests hidden><form><input name="subject"><textarea name="body"></textarea>
      <button type="submit">Подати</button></form><p role="status"></p><ol></ol></details></main>`}));
    await page.goto(url);
    await page.evaluate(async()=>{
      const {mountCustomerCabinet}=await import('/modules/customer-cabinet.js');
      const names={a:'Об’єкт А',b:'Об’єкт Б'};
      const makeReport=id=>{
        const start='2026-11-23',end='2026-11-29';
        return [{week_start:start,report:{project:names[id],period:{start,end},groups:[
          ['Кімната',[{date:start,description:'Дані '+names[id],quantity:'5',unit:'м²',subtotal:2500}]]
        ]}}];
      };
      window.aborted=[];
      window.releaseStale=[];
      const hold=name=>({abortSignal(signal){
        signal.addEventListener('abort',()=>window.aborted.push(name),{once:true});
        return new Promise(resolve=>window.releaseStale.push(()=>resolve({data:name==='archive'?[]:makeReport('a')})));
      },then(resolve){
        return new Promise(done=>window.releaseStale.push(()=>done({data:makeReport('a')}))).then(resolve);
      }});
      const db={rpc(name,args){
        if(name==='sbuild_customer_visible_projects') return {data:Object.keys(names).map(id=>({project_id:id,name:names[id]}))};
        if(name==='sbuild_customer_hidden_work_projects') return {data:[{project_id:'a',name:names.a}]};
        if(name==='sbuild_customer_hidden_work_archive') return args.p_project_id==='a'?hold('archive'):{data:[]};
        if(name==='sbuild_customer_report_snapshots') return args.p_project_id==='a'?hold('report'):{data:makeReport('b')};
        return {data:[]};
      }};
      const mounted=mountCustomerCabinet({db,panel:document.querySelector('main'),getActor:()=> 'synthetic-client',
        membershipTimeoutMs:50,contentTimeoutMs:100});
      void mounted.open();
    });
    const reportsWarning=page.getByText('Звіти недоступні. Спробуйте оновити.',{exact:true});
    const archiveWarning=page.getByText('Архів прихованих робіт не вдалося завантажити. Спробуйте оновити.',{exact:true});
    await reportsWarning.waitFor({timeout:1000});
    await archiveWarning.waitFor({timeout:1000});
    assert.deepEqual((await page.evaluate(()=>window.aborted)).sort(),['archive','report']);
    assert.equal(await page.getByText('Для цього об’єкта немає доступних звітів.',{exact:true}).count(),0);
    await page.getByLabel('Об’єкт').selectOption('b');
    const report=page.locator('[data-customer-reports]');
    await report.locator(':scope > details > summary').click();
    await report.getByText('Дані Об’єкт Б',{exact:true}).waitFor();
    await page.evaluate(async()=>{for(const release of window.releaseStale)release();await new Promise(requestAnimationFrame);});
    assert.equal(await report.getByText('Дані Об’єкт А',{exact:true}).count(),0);
    assert.equal(await reportsWarning.count(),0);
    assert.equal(await archiveWarning.count(),0);
    flow.assertClean();
  }finally{await flow.context.close();await browser.close();}
});

test('a damaged concealed-work copy does not hide another customer photo in the archive', async()=>{
  const browser=await launchBrowser();
  const flow=await openPage(browser,()=>{throw Error('No backend request expected');});
  try {
    const {page}=flow;
    const url=siteOrigin+'/qa-customer-archive-partial.html';
    await page.route(url,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html>
      <select data-app-language><option value="uk">UA</option><option value="en">EN</option></select><main>
      <select aria-label="Об’єкт"></select><button data-customer-refresh>Оновити</button><p role="status"></p>
      <div data-customer-reports></div><details data-customer-archive><summary>Архів</summary><div data-archive-photos></div></details>
      <details data-customer-requests hidden><form><input name="subject"><textarea name="body"></textarea>
      <button type="submit">Подати</button></form><p role="status"></p><ol></ol></details></main>`}));
    await page.goto(url);
    await page.evaluate(async()=>{
      const {mountAppLanguage}=await import('/modules/app-language.js');
      const {mountCustomerCabinet}=await import('/modules/customer-cabinet.js');
      mountAppLanguage({storage:null});
      const canvas=document.createElement('canvas');
      canvas.width=canvas.height=2;
      canvas.getContext('2d').fillRect(0,0,2,2);
      const valid=canvas.toDataURL('image/png').split(',')[1];
      window.archiveCalls=0;
      const db={rpc(name,args,options){
        if(options.get!==true)throw Error('Only reads in this fixture');
        if(name==='sbuild_customer_hidden_work_projects') return {data:[{project_id:'a',name:'Синтетичний об’єкт'}]};
        if(name==='sbuild_customer_hidden_work_archive'){
          if(args.p_project_id!=='a')throw Error('Wrong project');
          return {data:[{image_base64:'not a PNG copy',granted_at:'2026-06-02T12:00:00Z'},
            ...(window.archiveCalls++===0 ? [{image_base64:valid,granted_at:'2026-06-01T12:00:00Z'}] : [])]};
        }
        return {data:[]};
      }};
      await mountCustomerCabinet({db,panel:document.querySelector('main'),getActor:()=> 'synthetic-client'}).open();
    });
    const archive=page.locator('[data-customer-archive]');
    await page.waitForFunction(()=>!document.querySelector('[data-customer-archive]').hidden||
      [...document.querySelectorAll('main > [role=status]')].some(node=>!node.hidden&&node.textContent.startsWith('Архів')));
    assert.equal(await archive.getByRole('img',{includeHidden:true}).count(),1);
    await archive.locator('summary').click();
    const photo=archive.getByRole('img',{name:'Прихована робота · 2026-06-01'});
    await photo.waitFor();
    await page.waitForFunction(()=>document.querySelector('[data-customer-archive] img')?.naturalWidth===2);
    await page.getByText('Частину фото прихованих робіт не вдалося завантажити. Спробуйте оновити.',{exact:true}).waitFor();
    await page.locator('[data-app-language]').selectOption('en');
    await page.getByText('Some concealed-work photos could not be loaded. Try refreshing.',{exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>window.archiveCalls),1);
    await page.locator('[data-customer-refresh]').click();
    await page.getByText('The concealed-work archive could not be loaded. Try refreshing.',{exact:true}).waitFor();
    assert.equal(await archive.isVisible(),false);
    assert.equal(await archive.locator('img').count(),0);
    flow.assertClean();
  }finally{await flow.context.close();await browser.close();}
});

test('customer can open the approved report and sees only decodable photos in its selected project',async()=>{
  const browser=await launchBrowser();
  const flow=await openPage(browser,()=>{throw Error('No external service expected');});
  try {
    const {page}=flow;
    const url=siteOrigin+'/qa-customer-decodable-archive.html';
    await page.route(url,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html>
      <main><select aria-label="Об’єкт"></select><button data-customer-refresh>Оновити</button><p role="status"></p>
      <div data-customer-reports></div><details data-customer-archive><summary>Архів</summary><div data-archive-photos></div></details>
      <details data-customer-requests hidden><form><input name="subject"><textarea name="body"></textarea>
      <button type="submit">Подати</button></form><p role="status"></p><ol></ol></details></main>`}));
    await page.goto(url);
    await page.evaluate(async()=>{
      const {mountCustomerCabinet}=await import('/modules/customer-cabinet.js');
      const canvas=document.createElement('canvas');
      canvas.width=canvas.height=2;
      canvas.getContext('2d').fillRect(0,0,2,2);
      const valid=canvas.toDataURL('image/png').split(',')[1];
      const truncated=valid.slice(0,24); // PNG signature and base64 are valid but pixels cannot be decoded.
      window.calls=[];
      const db={rpc(name,args,options){
        window.calls.push([name,args,options?.get]);
        if(options.get!==true)throw Error('Only reads in this fixture');
        if(name==='sbuild_customer_visible_projects'||name==='sbuild_customer_hidden_work_projects') {
          return {data:[{project_id:'qa-project',name:'Об’єкт QA'}]};
        }
        if(name==='sbuild_customer_report_snapshots') return {data:[
          {week_start:'2026-11-23',report:{project:'Об’єкт QA',period:{start:'2026-11-23',end:'2026-11-29'},groups:[
            ['Кімната',[{date:'2026-11-23',description:'Погоджена робота QA',quantity:'5',unit:'м²',subtotal:2500}]]
          ]}}]};
        if(name==='sbuild_customer_hidden_work_archive') return {data:[
          {image_base64:truncated,granted_at:'2026-06-02T12:00:00Z'},
          {image_base64:valid,granted_at:'2026-06-01T12:00:00Z'}]};
        return {data:[]};
      }};
      await mountCustomerCabinet({db,panel:document.querySelector('main'),getActor:()=> 'qa-client'}).open();
    });
    const archive=page.locator('[data-customer-archive]');
    await archive.locator('summary').click();
    await page.waitForFunction(()=>[...document.querySelectorAll('[data-archive-photos] img')]
      .some(img=>img.complete&&img.naturalWidth===2));
    const partial=page.getByText('Частину фото прихованих робіт не вдалося завантажити. Спробуйте оновити.',{exact:true});
    await partial.waitFor({state:'visible'});
    assert.equal(await partial.count(),1);
    assert.deepEqual(await archive.locator('img').evaluateAll(images=>images.map(x=>x.naturalWidth)),[2]);
    const reports=page.locator('[data-customer-reports]');
    await reports.locator('summary').getByText('2026-11-23 — 2026-11-29',{exact:true}).click();
    await reports.getByText('Погоджена робота QA',{exact:true}).waitFor();
    const calls=await page.evaluate(()=>window.calls);
    assert.ok(calls.every(([,args,get])=>get===true&&(!args?.p_project_id||args.p_project_id==='qa-project')));
    assert.equal(calls.filter(([name])=>name==='sbuild_customer_hidden_work_archive').length,1);
    assert.equal(calls.filter(([name])=>name==='sbuild_customer_report_snapshots').length,1);
    flow.assertClean();
  }finally{await flow.context.close();await browser.close();}
});
