const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const {execFileSync} = require('node:child_process');
const {Client} = require('pg');
const {launchBrowser,openPage,siteOrigin} = require('./browser-fixture.cjs');

const id = n=>'20000000-0000-4000-8000-'+String(n).padStart(12,'0');
const [project,owner,worker,floor,room,pdfId,item,otherItem,report,proposal,catalog] =
  Array.from({length:11},(_,i)=>id(i+1));
const path = [project,room,pdfId+'.pdf'].join('/');
const bytes = fs.readFileSync(join(__dirname,'fixtures/graphic-plan.pdf'));
const pdf = {id:pdfId,room_id:room,project_id:project,file_size:bytes.length,storage_path:path,title:'Room plan'};
const zones = [{id:room,name:'Зала',kind:'room',project_id:project}];

async function disposable(t) {
  // No connection parameters or database URLs supplied by the host.
  const bin = process.env.TEST_PG_BIN || execFileSync('pg_config',['--bindir'],{encoding:'utf8'}).trim();
  const socket = fs.mkdtempSync(join(tmpdir(),'sbuild-trace-'));
  const data = join(socket,'data');
  const run = (name,...args)=>execFileSync(join(bin,name),args,{env:{PATH:process.env.PATH,LANG:'C'}});
  run('initdb','-D',data,'-U','postgres','--auth-local=trust','--auth-host=reject','--no-locale','-E','UTF8');
  run('pg_ctl','-D',data,'-l',join(socket,'postgres.log'),'-o',"-c listen_addresses='' -k "+socket,'-w','start');
  const clients = new Set();
  t.after(async()=>{
    await Promise.all([...clients].map(c=>c.end()));
    run('pg_ctl','-D',data,'-m','fast','-w','stop');
    fs.rmSync(socket,{recursive:true,force:true});
  });
  async function connect(database='sbuild_work_estimate_test'){
    const c = new Client({host:socket,port:5432,user:'postgres',database,ssl:false});
    await c.connect();
    clients.add(c);
    return c;
  }
  const admin = await connect('postgres');
  await admin.query('create database sbuild_work_estimate_test');
  const db = await connect();
  await db.query('create role service_role nologin');
  async function apply(...paths) {
    for (const file of paths) {
      try {await db.query(fs.readFileSync(file+'.sql','utf8'));}
      catch (e) {throw new Error(file+' '+e.message+' '+e.where);}
    }
  }
  await apply('tests/sql/work-assignments-fixture','supabase/staged/zone_hierarchy',
    'tests/sql/project-pdf-catalog-fixture','supabase/staged/project_pdf_catalog',
    'tests/sql/work-report-estimate-fixture');
  await db.query('alter table public.sbuild_work_reports add column quantity numeric');
  await apply(...['work_report_estimate_limits','../../tests/sql/estimate-import-jsonb-contract-baseline',
    'estimate_import_version_approval','estimate_import_room_provenance','estimate_measurements','estimate_pdf_checks',
    'approved_import_work_link','approved_import_work_drafts','additional_work_proposals',
    'estimate_version_trace'].map(p=>'supabase/staged/'+p));
  await apply('supabase/migrations/20261128003100_plan_analysis_quota','supabase/staged/plan_analysis_caps','supabase/staged/estimate_ai_review');
  await db.query(`
    insert into public.sbuild_profiles values ('${owner}','Owner','owner',true),('${worker}','Worker','worker',true);
    insert into public.sbuild_projects values ('${project}');
    insert into public.sbuild_project_members values ('${project}','${worker}');
    insert into public.sbuild_zones(id,project_id,name,kind,parent_id) values
      ('${floor}','${project}','F','floor',null),('${room}','${project}','Зала','room','${floor}');
    insert into public.sbuild_project_pdfs(id,project_id,room_id,storage_path,title,uploaded_by,file_size)
      values ('${pdfId}','${project}','${room}','${path}','Room plan','${owner}',${bytes.length});
  `);
  const session = async actor=>{
    const c = await connect();
    await c.query('set role authenticated');
    await c.query("select set_config('request.jwt.claim.sub',$1,false)",[actor]);
    return c;
  };
  t.diagnostic((await db.query('show server_version')).rows[0].server_version+' · private Unix socket');
  return {db,session,close:async c=>{clients.delete(c);await c.end();}};
}

test('registered room PDF through real draft RPC, fresh session, immutable plan, actuals and separate extra', {timeout:90000},async t=>{
  const {db,session,close}=await disposable(t);
  const claim=(c,consent)=>c.query('select public.sbuild_claim_estimate_review($1,$2,$3) ok',[project,'b'.repeat(64),consent]);
  const userOwner=await session(owner);
  await assert.rejects(claim(await session(worker),true),{code:'42501'});
  await assert.rejects(claim(userOwner,false),{code:'42501'});
  assert.equal((await claim(userOwner,true)).rows[0].ok,true);
  assert.equal((await db.query('select count(*) from sbuild_private.plan_analysis_calls')).rows[0].count,'1');
  t.diagnostic('AI: member denied, missing consent denied, one owner reservation');
  const browser=await launchBrowser();
  t.after(()=>browser.close());
  const {verifyBatch,verifyDocument}=await import('../supabase/functions/verify-estimate-pdf/check.mjs');
  const operations=[];
  const source={
    catalog:async key=>(await db.query('select * from public.sbuild_project_pdfs where id=$1',[key])).rows[0],
    download:async key=>{assert.equal(key,path);return bytes;},
    record:(op,marks)=>db.query('select public.sbuild_record_pdf_checks($1,$2,$3)',[owner,op,JSON.stringify(marks)])
  };
  let failure;
  const allowed=new Set(['sbuild_save_estimate_import','sbuild_list_estimate_imports',
    'sbuild_list_estimate_import_versions','sbuild_get_estimate_import','sbuild_review_approved_import_work_link',
    'sbuild_estimate_version_trace','sbuild_link_estimate_extra']);
  async function login(){
    const sql = await session(owner);
    const user={id:owner,aud:'authenticated'};
    const flow=await openPage(browser,async({method,pathname,body})=>{
      if(pathname==='/auth/v1/token') return {json:{access_token:'mock',refresh_token:'mock',expires_in:3600,user}};
      if(pathname==='/auth/v1/user') return {json:user};
      if(pathname==='/storage/v1/object/sbuild-project-pdfs/'+path) return {body:bytes,headers:{'content-type':'application/pdf'}};
      if(pathname==='/functions/v1/verify-estimate-pdf'){
        try {await verifyBatch(body,source);} catch(e){failure=e;console.error(e);return {status:403,json:{verified:false}};}
        return {json:{verified:true}};
      }
      const name=pathname.split('/').at(-1);
      if (method==='GET' && pathname.startsWith('/rest/v1/')){
        if(name==='sbuild_estimate_import_version_approvals')
          return {json:(await sql.query('select approved_at from public.sbuild_estimate_import_version_approvals')).rows};
        const tables={sbuild_profiles:[{full_name:'Owner',role:'owner',active:true}],
          sbuild_projects:[{id:project,name:'Synthetic',status:'active'}],sbuild_zones:zones,
          sbuild_project_pdfs:[pdf]};
        return {json:tables[name]??[]};
      }
      if(!allowed.has(name))return;
      const keys=Object.keys(body);
      assert.ok(keys.every(k=>/^p_[a-z_]+$/.test(k)));
      const values=keys.map(k=>typeof body[k]==='object'?JSON.stringify(body[k]):body[k]);
      const query='select public.'+name+'('+keys.map((k,i)=>k+'=> $'+(i+1)).join(',')+') as result';
      if(name==='sbuild_save_estimate_import'&&!operations.length){
        const forged=structuredClone(body.p_rows);
        forged[0].measurement.points[0][0]+=1;
        const altered=values.slice();
        altered[keys.indexOf('p_rows')]=JSON.stringify(forged);
        await assert.rejects(sql.query(query,altered),{code:'23514'});
      }
      const result=(await sql.query(query,values)).rows[0].result;
      if(name==='sbuild_save_estimate_import'){
        operations.push(body);
        if(operations.length===1) return {status:503,json:{message:'synthetic lost response'}};
      }
      return {json:result};
    },{viewport:{width:1440,height:1400}});
    const {page}=flow;
    await page.goto(siteOrigin+'/app.html');
    await page.waitForFunction(()=>typeof document.querySelector('#login').onsubmit==='function');
    await page.locator('#email').fill('local@example.invalid');
    await page.locator('#password').fill('synthetic-only');
    await page.locator('#login button').first().click();
    await page.locator('#navMenu').click();
    await page.locator('[data-tab="drawings"]:visible').first().click();
    const estimate=()=>page.getByText('Попередній кошторис із PDF',{exact:true}).click();
    await estimate();
    const control=k=>page.locator('[data-estimate-'+k+']');
    await control('project').selectOption(project);
    async function openPdf(){
      const archive=page.locator('#privateDrawingArchive');
      await archive.locator(':scope > summary').click();
      await archive.getByRole('button',{name:'Відкрити PDF'}).click();
      await page.locator('#drawingOpenedName').filter({hasText:pdf.title}).waitFor();
      await page.locator('#openPdf').click();
      await page.locator('#pdfMeasure summary').click();
      await page.locator('#drawingPagePreview svg').waitFor();
    }
    return {page,estimate,control,openPdf,sql,finish:async()=>{
      flow.assertClean(); await flow.context.close(); await close(sql);
    }};
  }
  const first=await login();
  await first.control('new').click();
  await first.openPdf();
  const field=k=>first.page.locator('#pdfMeasure [name='+k+']');
  const svg=first.page.locator('#drawingPagePreview svg');
  async function draw(y){
    await svg.evaluate(el=>el.scrollIntoView({block:'center'}));
    const box=await svg.boundingBox();
    for(const x of [0.2,0.6])await first.page.mouse.click(box.x+x*box.width,box.y+y*box.height);
  }
  await draw(0.25);
  await field('length').fill('5');
  await field('scale').click();
  await draw(0.5);
  await field('label').fill('Line');
  await field('verified').check();
  await field('add').click();
  await first.estimate();
  await first.control('title').fill('Room');
  await first.control('save').click();
  await first.page.getByText('Не вдалося виконати операцію з чернеткою.',{exact:true}).waitFor();
  await first.control('save').click();
  await first.page.getByText('Збережено версію 1.',{exact:true}).waitFor();
  assert.equal(operations.length,2);
  assert.deepEqual(operations[1],operations[0]);
  const doc=operations[0].p_import_id;
  const row=operations[0].p_rows[0];
  assert.equal(row.roomLabel,'Зала');
  assert.deepEqual(row.measurement.document,{projectId:project,pdfId,roomId:room});
  await first.finish();
  t.diagnostic('Lost response retried with the same operation; closed the initial browser and database sessions.');

  const next=await login();
  await next.control('import').selectOption(doc);
  await next.control('open').click();
  await next.page.getByText('Відкрито версію 1.',{exact:true}).waitFor();
  await next.openPdf();
  await next.page.locator('#drawingPagePreview svg text').filter({hasText:'M1.1'}).waitFor();
  await next.estimate();
  const args=[project,doc];
  const snapshot=async()=> (await next.sql.query('select public.sbuild_get_estimate_import($1,$2,1) v',args)).rows[0].v;
  const before=await snapshot();
  assert.equal(before.rows[0].measurement.pdfSha256,row.measurement.pdfSha256);
  assert.ifError(failure);
  const mark=row.measurement;
  const info=await source.catalog(pdfId);
  const modified=Buffer.from(bytes);
  modified[modified.length-1]^=1;
  await assert.rejects(verifyDocument(modified,info,[mark]),/Unverified/);
  for(const change of [
    m=>m.page=999, m=>m.points[0][0]=-99999, m=>m.scale.metres*=2,
    m=>m.document.projectId=id(77),m=>m.review.quantity+=1
  ]){
    const altered=structuredClone(mark);
    change(altered);
    await assert.rejects(verifyDocument(bytes,info,[altered]),/Unverified/);
  }
  await assert.rejects(next.sql.query('select public.sbuild_record_pdf_checks($1,$2,$3)',[owner,id(91),'[]']),{code:'42501'});
  t.diagnostic('Byte substitution, page, bounds, scale, project, quantity, forged SQL receipt and post-check modification rejected. Reopened exact mark.');
  if(process.env.VERIFIED_DRAWINGS_ONLY){await next.finish();return;}
  await next.sql.query('select public.sbuild_approve_estimate_import_version(gen_random_uuid(),$1,$2,1)',args);
  await db.query(`insert into public.sbuild_estimate_items(id,project_id,zone_id,catalog_id,description,unit,quantity,status)
    values ($1,$2,$3,$4,'Line',$5,$6,'approved'),($7,$2,$8,$4,'Other',$5,$6,'approved')`,
    [item,project,room,catalog,row.unit,row.quantity,otherItem,floor]);
  const map=target=>next.sql.query('select public.sbuild_link_approved_import_work($1,$2,1,$3)',[...args,{'1':target}]);
  await assert.rejects(map(otherItem),{code:'23514'});
  await map(item);
  await db.query(`insert into public.sbuild_work_reports(id,project_id,zone_id,catalog_id,unit,quantity,worker_id,status,estimate_item_id)
     values ($1,$2,$3,$4,$5,2,$6,'submitted',$7)`,[report,project,room,catalog,row.unit,worker,item]);
  await db.query("update public.sbuild_work_reports set status='owner_approved' where id=$1",[report]);
  const member=await session(worker);
  await assert.rejects(member.query('select public.sbuild_estimate_version_trace($1,$2,1)',args),{code:'42501'});
  await member.query("select public.sbuild_propose_additional_work($1,$2,$3,'Extra','шт',1)",[proposal,project,room]);
  const link=()=>next.sql.query('select public.sbuild_link_estimate_extra($1,$2,1,1,$3)',[...args,proposal]);
  await assert.rejects(link(),{code:'23514'});
  await next.sql.query("select public.sbuild_review_additional_work($1,'accepted','ok')",[proposal]);
  await next.control('check-approval').click();
  await next.control('review-work-link').click();
  await next.page.getByRole('button',{name:'План, факт і додаткові роботи'}).click();
  const trace=next.control('work-link-rows');
  await trace.getByText(/Факт 2 .*Відхилення -3/).waitFor();
  await trace.getByText(new RegExp(report)).waitFor();
  await trace.locator('select').selectOption(proposal);
  next.page.once('dialog',d=>d.accept());
  await trace.getByRole('button',{name:'Прив’язати без зміни плану'}).click();
  await trace.getByText(/Додаткова робота · Extra/).waitFor();
  await link();
  assert.deepEqual(await snapshot(),before);
  assert.equal((await db.query('select * from sbuild_private.estimate_extra_sources')).rowCount,1);
  await next.finish();
  t.diagnostic('New login and SQL connection recovered the room mark; plan 5, approved 2, delta −3, extra linked once, snapshot identical.');
});
