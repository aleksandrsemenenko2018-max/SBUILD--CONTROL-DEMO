const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('the report editor lists only the current project’s worker issues and keeps draft text', async () => {
  const browser = await launchBrowser();
  const flow = await openPage(browser, () => undefined);
  try {
    const { page } = flow;
    await page.route(siteOrigin + '/qa-worker-report-issues.html', route => route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: `<!doctype html><textarea id="draft">Чернетка</textarea>
        <details><summary>Питання</summary><p role="status"></p><div data-worker-report-issues></div></details>
        <script type="module">
          import { mountWorkerReportIssues } from '/modules/worker-report-issues.js';
          let scope={actor:'qa-worker',projectId:'first'};
          window.calls=[];
          const db={ async rpc(name,params) {
            window.calls.push([name,params]);
            if (name==='sbuild_worker_resolve_report_issue') return { data:params.p_issue_id };
            if (params.p_project_id==='first') return new Promise(resolve=>{
              window.resolveFirst=()=>resolve({ data:[{id:'first-issue',title:'Старе питання'}] });
            });
            return { data:[{id:'second-issue',title:'Питання об’єкта Б'}] };
          }};
          const controller=mountWorkerReportIssues({ panel:document.querySelector('details'),db,getScope:()=>scope });
          window.move=()=>{scope={actor:'qa-worker',projectId:'second'}; controller.sync();};
          window.signOut=()=>{scope=null; controller.reset();};
        </script>`,
    }));
    await page.goto(siteOrigin + '/qa-worker-report-issues.html');
    await page.getByText('Питання',{exact:true}).click();
    await page.waitForFunction(()=>typeof window.resolveFirst==='function');
    await page.evaluate(()=>{ window.move(); window.resolveFirst(); });
    await page.getByRole('heading',{name:'Питання об’єкта Б'}).waitFor();
    assert.equal(await page.getByText('Старе питання',{exact:true}).count(),0);
    await page.getByLabel('Як вирішили питання').fill('Відновлено');
    await page.getByRole('button',{name:'Позначити вирішеним'}).click();
    await page.getByText('Питання позначено вирішеним.').waitFor();
    assert.equal(await page.locator('#draft').inputValue(),'Чернетка');
    const calls=await page.evaluate(()=>window.calls);
    assert.deepEqual(calls.at(-1),['sbuild_worker_resolve_report_issue',{
      p_project_id:'second',p_issue_id:'second-issue',p_resolution:'Відновлено',
    }]);
    await page.evaluate(()=>window.signOut());
    assert.ok(!(await page.locator('details').isVisible()));
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('keyboard focus identifies which worker issue a note or resolution action belongs to', async () => {
  const browser=await launchBrowser();
  const flow=await openPage(browser,()=>{throw Error('No server request expected');});
  try {
    const {page}=flow;
    await page.route(siteOrigin+'/qa-worker-report-focus.html',route=>route.fulfill({contentType:'text/html; charset=utf-8',
      body:'<!doctype html><details open><summary>QA</summary><p role="status"></p><div data-worker-report-issues></div></details>'}));
    await page.goto(siteOrigin+'/qa-worker-report-focus.html');
    await page.evaluate(async()=>{
      const {mountWorkerReportIssues}=await import('/modules/worker-report-issues.js');
      const panel=document.querySelector('details');
      const db={async rpc(name){
        if (name!=='sbuild_worker_report_issues') throw Error('No write expected');
        return {data:[{id:'a',title:'Протікання труби'},{id:'b',title:'Тріщина стіни'}]};
      }};
      await mountWorkerReportIssues({panel,db,getScope:()=>({actor:'worker',projectId:'test'})}).sync();
    });
    await page.locator('summary').focus();
    for (const title of ['Протікання труби','Тріщина стіни']) {
      await page.keyboard.press('Tab');
      const first=await page.locator(':focus').evaluate(node=>({
        type:node.tagName, context:document.getElementById(node.getAttribute('aria-describedby'))?.textContent,
      }));
      assert.deepEqual(first,{type:'TEXTAREA',context:title});
      await page.keyboard.press('Tab');
      const second=await page.locator(':focus').evaluate(node=>({
        type:node.tagName, context:document.getElementById(node.getAttribute('aria-describedby'))?.textContent,
      }));
      assert.deepEqual(second,{type:'BUTTON',context:title});
    }
    flow.assertClean();
  } finally { await flow.context.close(); await browser.close(); }
});
