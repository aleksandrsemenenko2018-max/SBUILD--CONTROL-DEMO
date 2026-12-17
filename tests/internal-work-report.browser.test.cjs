const assert=require('node:assert/strict');
const {test}=require('node:test');
const {launchBrowser,openPage,siteOrigin}=require('./browser-fixture.cjs');

test('only the active owner can read the exact two-sided internal project work report',async()=>{
  const browser=await launchBrowser();
  const project='00000000-0000-4000-8000-000000000581';
  const other='00000000-0000-4000-8000-000000000582';
  const ids=['00000000-0000-4000-8000-000000000583','00000000-0000-4000-8000-000000000584'];
  const work=[
    {id:ids[0],project_id:project,status:'owner_approved',work_date:'2026-11-23',description:'Рядок А QA',
      quantity:'2.5',unit:'м²',worker_rate:'120.10',client_rate:'200.20'},
    {id:ids[1],project_id:project,status:'owner_approved',work_date:'2026-11-24',description:'Рядок Б QA',
      quantity:'1',unit:'шт',worker_rate:'12.17',client_rate:'20.11'},
  ];
  async function openRole(role, active=true){
    const actor={id:'00000000-0000-4000-8000-000000000585',aud:'authenticated'};
    const reads=[];
    const flow=await openPage(browser,({method,pathname,searchParams})=>{
      if(method==='POST'&&pathname==='/auth/v1/token') return {json:{
        user:actor,access_token:'synthetic-access',refresh_token:'synthetic-refresh',expires_in:3600}};
      if(method==='GET'&&pathname==='/auth/v1/user')return {json:actor};
      if(method==='GET'&&pathname.startsWith('/rest/v1/')){
        if(pathname.endsWith('/sbuild_profiles'))return {json:[{role,active,full_name:'Test User'}]};
        if(pathname.endsWith('/sbuild_projects'))return {json:[{id:project,name:'Проєкт A'},{id:other,name:'Проєкт B'}]};
        if(pathname.endsWith('/sbuild_owner_work_report_rates')){
          const scope=searchParams.get('p_project_id');
          reads.push(scope);
          return {json:scope===project ? work : []};
        }
        return {json:[]};
      }
    });
    const {page}=flow;
    await page.addInitScript(()=>{
      window.paperCopies=[];
      window.open=()=>{
        const printDoc=document.implementation.createHTMLDocument('');
        return {document:printDoc,closed:false,opener:window,focus(){},close(){this.closed=true;},
          print(){window.paperCopies.push({body:printDoc.body.textContent,tables:printDoc.querySelectorAll('table').length,
            lang:printDoc.documentElement.lang,opener:this.opener===null,title:printDoc.title});}};
      };
    });
    await page.goto(siteOrigin+'/app.html');
    await page.waitForFunction(()=>typeof document.querySelector('#login').onsubmit==='function');
    await page.locator('#email').fill('reports@example.invalid');
    await page.locator('#password').fill('synthetic-password');
    await page.locator('#login button').first().click();
    if(role!=='client') {
      await page.locator('nav [data-tab=reports]').click();
      await page.locator('#sbuildControlAnalytics > summary').click();
      await page.locator('#controlProject option[value="'+project+'"]').waitFor({state:'attached'});
    } else await page.locator('#workspace').waitFor({state:'hidden'});
    return {flow,page,reads};
  }
  const contexts=[];
  try{
    const owner=await openRole('owner');
    contexts.push(owner);
    const report=owner.page.locator('#internalWorkReport');
    assert.equal(await report.count(),1);
    await report.locator('summary').click();
    const table=report.getByRole('table');
    await table.waitFor();
    await table.getByRole('columnheader',{name:'Виконані роботи й нарахування виконавцю',exact:true}).waitFor();
    await table.getByRole('columnheader',{name:'Ціна замовника',exact:true}).waitFor();
    assert.match(await table.getByRole('row',{name:/Рядок А QA/}).innerText(),/2\.5\sм².*300,25\sгрн.*200\.20.*500,50\sгрн/s);
    assert.match(await table.getByRole('row',{name:/Рядок Б QA/}).innerText(),/1\sшт.*12,17\sгрн.*20\.11.*20,11\sгрн/s);
    assert.match(await table.locator('tfoot').innerText(),/312,42\sгрн.*520,61\sгрн/s);
    await report.getByText('Без підтвердженої спеціальності',{exact:true}).waitFor();
    assert.doesNotMatch(await report.innerText(),/Виплачено|Маржа/i);
    const print=report.getByRole('button',{name:'Друк внутрішнього звіту',exact:true});
    assert.equal(await print.count(),1);
    await print.click();
    const copies=await owner.page.evaluate(()=>window.paperCopies);
    assert.equal(copies.length,1);
    assert.equal(copies[0].tables,1);
    assert.equal(copies[0].opener,true);
    assert.equal(copies[0].lang,'uk');
    assert.equal(copies[0].title,'Внутрішній звіт про роботи');
    assert.match(copies[0].body,/Проєкт A.*Рядок А QA.*Рядок Б QA.*312,42.*520,61/s);
    assert.doesNotMatch(copies[0].body,/марж|планові виплати|позначено виплаченим|зареєстровані витрати|Проєкт B/i);
    assert.deepEqual(owner.reads.filter(id=>id===project),[project]);
    await owner.page.locator('#controlProject').selectOption(other);
    await report.getByText('На цьому об’єкті немає затверджених робіт.',{exact:true}).waitFor();
    assert.equal(await report.getByText('Рядок А QA',{exact:true}).count(),0);
    assert.equal(await print.isDisabled(),true);
    assert.equal(await owner.page.evaluate(()=>window.paperCopies.length),1);
    assert.deepEqual(owner.reads.filter(Boolean),[project,other]);
    owner.flow.assertClean();
    for(const role of ['worker','client']){
      const viewer=await openRole(role);
      contexts.push(viewer);
      assert.equal(await viewer.page.locator('#internalWorkReport').isVisible(),false);
      assert.equal(await viewer.page.locator('#internalWorkReport table').count(),0);
      assert.equal(viewer.reads.length,0);
      assert.equal(await viewer.page.evaluate(()=>window.paperCopies.length),0);
      viewer.flow.assertClean();
    }
  }finally{
    for(const {flow} of contexts)await flow.context.close();
    await browser.close();
  }
});
