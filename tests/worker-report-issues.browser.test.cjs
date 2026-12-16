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
