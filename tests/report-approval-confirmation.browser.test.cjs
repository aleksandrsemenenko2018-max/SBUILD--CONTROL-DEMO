const assert=require('node:assert/strict');
const {test}=require('node:test');
const {launchBrowser,openPage,siteOrigin}=require('./browser-fixture.cjs');

test('ordinary report approvals acknowledge only the row actually transitioned', async()=>{
  const browser=await launchBrowser();
  const owner={id:'10000000-0000-4000-8000-000000000181',aud:'authenticated'};
  const project={id:'10000000-0000-4000-8000-000000000182',name:'QA'};
  const report={id:'10000000-0000-4000-8000-000000000183',project_id:project.id,
    worker_id:'10000000-0000-4000-8000-000000000184',status:'submitted',approval_route:'two_stage',
    description:'Синтетичний монтаж',quantity:7.5,unit:'м²',work_date:'2026-12-01'};
  const writes=[];
  const flow=await openPage(browser,({method,pathname,body,searchParams})=>{
    if(method==='POST'&&pathname==='/auth/v1/token')return {json:{
      user:owner,access_token:'synthetic',refresh_token:'synthetic-refresh',expires_in:3600,
    }};
    if(method==='GET'&&pathname==='/auth/v1/user')return {json:owner};
    if(method==='PATCH'&&pathname==='/rest/v1/sbuild_work_reports'){
      writes.push([searchParams.get('id'),searchParams.get('status'),body.status]);
      if(writes.length===1)return {json:[]};
      report.status=body.status;
      return {json:[{id:report.id,status:report.status}]};
    }
    if(method==='GET'&&pathname.startsWith('/rest/v1/')){
      if(pathname.endsWith('/sbuild_profiles'))return {json:[{full_name:'QA',role:'owner',active:true}]};
      if(pathname.endsWith('/sbuild_projects'))return {json:[project]};
      if(pathname.endsWith('/sbuild_work_reports'))return {json:[{...report}]};
      return {json:[]};
    }
  });
  try {
    const {page}=flow;
    await page.goto(siteOrigin+'/app.html');
    await page.waitForFunction(()=>typeof document.querySelector('#login').onsubmit==='function');
    await page.locator('#email').fill('qa-approval@example.invalid');
    await page.locator('#password').fill('synthetic-password');
    await page.locator('#login button').first().click();
    await page.locator('nav [data-tab=reports]').click();
    await page.locator('#reports summary').filter({hasText:/^Звіти та погодження$/}).click();
    const list=page.locator('#reportList');
    const first=list.getByRole('button',{name:'Погодити виконробом'});
    const status=page.locator('#status');
    await first.click();
    await page.waitForFunction(()=>document.querySelector('#status').textContent.match(/Стан звіту змінився|Перший етап погоджено/));
    assert.match(await status.textContent(),/Стан звіту змінився/);
    assert.doesNotMatch(await status.textContent(),/Перший етап погоджено/);
    assert.equal(report.status,'submitted');
    await first.click();
    await list.getByText(/Погоджено виконробом/).waitFor();
    const final=list.getByRole('button',{name:'Затвердити директором'});
    page.once('dialog',dialog=>dialog.accept());
    await final.click();
    await list.getByText(/Затверджено директором/).waitFor();
    assert.deepEqual(writes,[
      ['eq.'+report.id,'eq.submitted','foreman_approved'],
      ['eq.'+report.id,'eq.submitted','foreman_approved'],
      ['eq.'+report.id,'eq.foreman_approved','owner_approved'],
    ]);
    flow.assertClean();
  } finally { await flow.context.close(); await browser.close(); }
});
