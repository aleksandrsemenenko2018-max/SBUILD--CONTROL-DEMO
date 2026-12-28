const assert=require('node:assert/strict');
const {test}=require('node:test');
const {launchBrowser,openPage,siteOrigin}=require('./browser-fixture.cjs');

test('Finance cycle | actual app queue, explicit zero and blocked exports',async t=>{
 const browser=await launchBrowser();
 t.after(()=>browser.close());
 const p='00000000-0000-4000-8000-000000000001';
 const user={id:p,email:'owner@example.invalid',aud:'authenticated',role:'authenticated'};
 const row={id:'line',author:'worker',request:'request',revision:1,canReturn:true,
  date:'2026-11-24',description:'Штукатурка',quantity:1.5,unit:'м²',worker:null,client:null};
 let pending=true;
 const {page,seen,errors}=await openPage(browser,({pathname,method,body})=>{
  if(pathname==='/auth/v1/token')return {json:{access_token:'test',refresh_token:'test',expires_in:3600,user}};
  if(pathname==='/auth/v1/user')return {json:user};
  if(pathname.endsWith('/sbuild_profiles'))return {json:[{full_name:'Director',role:'owner',active:true}]};
  if(pathname.endsWith('/sbuild_projects'))return {json:[{id:p,name:'Об’єкт'}]};
  if(pathname.endsWith('/sbuild_volume_queue'))return {json:[row]};
  if(pathname.endsWith('/sbuild_confirm_price')){
   row[body.p_side]=Number(body.p_price);
   return {json:body.p_decision};
  }
  if(pathname.endsWith('/sbuild_review_volume')){row.reason=body.p_reason;return {json:2}}
  if(pathname.endsWith('/sbuild_client_price_review'))return {json:{
   reviewedPrices:[{id:'paid',rate:2.01,quantity:1.5}],pending:pending?[{...row,work_date:row.date}]:[]}};
  if(pathname.endsWith('/sbuild_owner_work_report_rates'))return {json:[{id:'paid',work_date:row.date,
   description:'Підлога',unit:'м²',quantity:1.5,client_rate:2.01,worker_rate:9999,status:'owner_approved'}]};
  if(pathname.startsWith('/rest/v1/'))return {json:[]};
 });
 page.setDefaultTimeout(7000);
 page.on('pageerror',e=>t.diagnostic(e.message));
 await page.goto(siteOrigin+'/app.html');
 await page.waitForFunction(()=>typeof document.querySelector('#login').onsubmit==='function');
 await page.fill('#email',user.email);await page.fill('#password','fake-password');
 await page.locator('#login button').first().click();
 await page.locator('[data-tab="reports"]').click();
 const queue=page.locator('#volumeQueue');
 await queue.getByText('Штукатурка',{exact:false}).waitFor({state:'attached'});
 await queue.evaluate(el=>{for(let p=el.parentElement;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true});
 await queue.getByLabel(/Робітник/).fill('0');
 await queue.getByText('Погодити · Робітник').click();
 assert.ok(!seen.some(x=>x.pathname.endsWith('/sbuild_confirm_price')));
 page.once('dialog',d=>d.accept());
 await queue.getByText('Погодити 0 грн · Робітник').click();
 await queue.getByText('Робітник · погоджено 0 грн').waitFor();
 assert.equal(seen.find(x=>x.pathname.endsWith('/sbuild_confirm_price')).body.p_zero,true);
 await queue.getByLabel('Причина повернення групи').fill('Переміряти');
 await queue.getByText('Повернути на виправлення').click();
 await queue.getByText('Повернуто — Переміряти').waitFor();
 await page.locator('#sbuildPhotos > summary').click();
 await page.locator('#photoProject option').filter({hasText:'Об’єкт'}).waitFor({state:'attached'});
 await page.fill('#clientWeek','2026-11-23');
 const build=()=>page.click('#clientReportBuild');
 await build();
 const result=page.locator('#clientReportResult');
 await result.getByText(/Штукатурка/).first().waitFor();
 for(const id of ['Print','Csv','Xlsx'])assert.ok(await page.isDisabled('#clientReport'+id));
 assert.doesNotMatch(await result.innerText(),/9999/);
 pending=false;await build();
 await page.waitForSelector('#clientReportCsv:enabled');
 pending=true;await page.click('#clientReportCsv');
 await page.waitForSelector('#clientReportCsv:disabled');
 assert.equal(await result.innerText(),'');
 assert.deepEqual(errors,[]);
});

test('Finance cycle | author corrects a returned group and transfers once without rate fields',async t=>{
 const browser=await launchBrowser();
 t.after(()=>browser.close());
 const actor='00000000-0000-4000-8000-000000000002';
 const p='00000000-0000-4000-8000-000000000003';
 const user={id:actor,email:'worker@example.invalid',aud:'authenticated',role:'authenticated'};
 let row={id:'line',author:actor,request:'batch',revision:2,reason:'Переміряти',date:'2026-11-24',
  description:'Монтаж',quantity:1.5,unit:'м²',name:'Майстер',zone:'Зала'};
 const {page,seen,errors}=await openPage(browser,({pathname,body})=>{
  if(pathname==='/auth/v1/token')return {json:{access_token:'test',refresh_token:'test',expires_in:3600,user}};
  if(pathname==='/auth/v1/user')return {json:user};
  if(pathname.endsWith('/sbuild_profiles'))return {json:[{full_name:'Майстер',role:'worker',active:true}]};
  if(pathname.endsWith('/sbuild_projects'))return {json:[{id:p,name:'Об’єкт'}]};
  if(pathname.endsWith('/sbuild_volume_queue'))return {json:row?[row]:[]};
  if(pathname.endsWith('/sbuild_review_volume')){
    row={...row,reason:null,revision:3,quantity:body.p_quantity,ready:true};
    return {json:3};
  }
  if(pathname.endsWith('/sbuild_transfer_volumes')){row=null;return {json:['line']}}
  if(pathname.startsWith('/rest/v1/'))return {json:[]};
 });
 await page.goto(siteOrigin+'/app.html');
 await page.waitForFunction(()=>typeof document.querySelector('#login').onsubmit==='function');
 await page.fill('#email',user.email);await page.fill('#password','fake-password');
 await page.locator('#login button').first().click();
 await page.locator('[data-tab="reports"]').click();
 const queue=page.locator('#volumeQueue');
 await queue.getByText('Повернуто — Переміряти').waitFor({state:'attached'});
 await queue.evaluate(el=>{for(let p=el.parentElement;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true});
 await queue.getByLabel('Обсяг',{exact:true}).fill('1,25');
 await queue.getByText('Виправити і подати групу повторно').click();
 await queue.getByText('Монтаж · 1.25 м²').waitFor();
 assert.equal(await queue.getByText(/Погодити/).count(),0);
 await queue.getByText('Передати на погодження робіт').click();
 await queue.getByText('Черга порожня').waitFor();
 assert.deepEqual(seen.filter(x=>x.pathname.endsWith('/sbuild_transfer_volumes')).map(x=>x.body),
   [{p_project:p,p_request:'batch',p_revision:3}]);
 assert.deepEqual(errors,[]);
});
