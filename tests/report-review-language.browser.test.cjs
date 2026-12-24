const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('returned report and foreman approval use the current language without writing during language switches', async () => {
  const browser = await launchBrowser();
  const worker = {id:'10000000-0000-4000-8000-000000000022',aud:'authenticated'};
  const foreman = {id:'10000000-0000-4000-8000-000000000021',aud:'authenticated'};
  const project={id:'10000000-0000-4000-8000-000000000023',name:'Об’єкт QA'};
  const zone={id:'10000000-0000-4000-8000-000000000025',project_id:project.id,name:'Зона QA'};
  const report={id:'10000000-0000-4000-8000-000000000024',project_id:project.id,zone_id:zone.id,worker_id:worker.id,
    status:'returned',approval_route:'two_stage',return_reason:'Причина QA',description:'Робота QA',quantity:10,unit:'м²',work_date:'2026-12-01'};
  const writes=[], contexts=[];
  async function open(actor,role){
    const flow=await openPage(browser,({method,pathname,body})=>{
      if(method==='POST'&&pathname==='/auth/v1/token')return {json:{access_token:'synthetic',refresh_token:'synthetic',expires_in:3600,user:actor}};
      if(method==='GET'&&pathname==='/auth/v1/user')return {json:actor};
      if(method==='POST'&&pathname.endsWith('/sbuild_resubmit_work_report')){
        writes.push(body); Object.assign(report,{status:'submitted',return_reason:null,description:body.p_description,quantity:body.p_quantity});
        return {json:true};
      }
      if(method==='PATCH'&&pathname.endsWith('/sbuild_work_reports')){
        writes.push(body); report.status=body.status; return {json:[{id:report.id,status:report.status}]};
      }
      if(method!=='GET')return;
      if(pathname.endsWith('/sbuild_profiles'))return {json:[{full_name:'QA',role,active:true}]};
      if(pathname.endsWith('/sbuild_projects'))return {json:[project]};
      if(pathname.endsWith('/sbuild_project_zones')||pathname.endsWith('/sbuild_zones'))return {json:[zone]};
      if(pathname.endsWith('/sbuild_work_reports'))return {json:[{...report}]};
      return {json:[]};
    });
    contexts.push(flow);
    const {page}=flow;
    await page.goto(siteOrigin+'/app.html');
    await page.waitForFunction(()=>typeof document.querySelector('#login').onsubmit==='function');
    await page.locator('#email').fill(role+'@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('nav [data-tab=reports]').click();
    await page.locator('#reports summary').filter({hasText:/^Звіти та погодження$/}).click();
    return {page,list:page.locator('#reportList'),lang:page.locator('select[data-app-language]')};
  }
  try{
    const author=await open(worker,'worker');
    await author.list.getByText('Причина повернення: Причина QA',{exact:true}).waitFor();
    await author.page.getByText('＋ Новий звіт',{exact:true}).click();
    const draft=author.page.locator('#reportForm');
    await draft.locator('#reportProject').selectOption(project.id);
    await draft.locator('#reportZone').selectOption(zone.id);
    await draft.locator('[name=description]').fill('Окрема незаписана чернетка');
    await draft.locator('[name=quantity]').fill('4.25');
    await author.lang.selectOption('en');
    assert.match(await author.list.textContent(),/Return reason: Причина QA/);
    assert.match(await author.list.textContent(),/Робота QA.*Returned for correction/);
    await author.lang.selectOption('ru');
    assert.match(await author.list.textContent(),/Причина возврата: Причина QA/);
    assert.equal(await draft.locator('[name=description]').inputValue(),'Окрема незаписана чернетка');
    assert.equal(await draft.locator('[name=quantity]').inputValue(),'4.25');
    assert.equal(await draft.locator('#reportZone').inputValue(),zone.id);
    assert.deepEqual(writes,[]);
    const approvals=author.page.locator('#reports [data-i18n="reportEditor.list"]');
    if (!await approvals.evaluate(node=>node.closest('details').open)) await approvals.click();
    const prompts=[], answers=['Робота QA уточнена','8,5'];
    author.page.on('dialog',async dialog=>{prompts.push(dialog.message());await dialog.accept(answers.shift());});
    await author.list.getByRole('button',{name:'Подать исправление'}).click();
    await author.list.getByText(/Робота QA уточнена.*Отправлено на согласование/).waitFor();
    assert.deepEqual(prompts,['Исправленное описание','Исправленный объём']);
    assert.deepEqual(writes,[{p_report_id:report.id,p_description:'Робота QA уточнена',p_quantity:8.5}]);
    const manager=await open(foreman,'foreman');
    await manager.list.getByRole('button',{name:'Погодити виконробом'}).waitFor();
    await manager.lang.selectOption('en');
    await manager.list.getByRole('button',{name:'Approve as foreman'}).click();
    await manager.page.waitForFunction(()=>document.querySelector('#status').textContent === 'First approval stage completed.');
    await manager.lang.selectOption('uk');
    assert.equal(await manager.page.locator('#status').textContent(),'Перший етап погоджено');
    assert.deepEqual(writes[1],{status:'foreman_approved',foreman_approved_by:foreman.id});
    for(const flow of contexts)flow.assertClean();
  }finally{for(const flow of contexts)await flow.context.close();await browser.close();}
});
