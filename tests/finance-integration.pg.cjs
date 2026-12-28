const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {join}=require('node:path');
const {execFileSync}=require('node:child_process');
const {Client}=require('pg');
const {randomUUID:uuid}=require('node:crypto');
const file=p=>fs.readFileSync(p,'utf8');
const staged=name=>file('supabase/staged/'+name+'.sql');
async function temporaryDb(t){
 const dir=fs.mkdtempSync('/tmp/sbuild-finance-');
 const bin=process.env.TEST_PG_BIN;
 const run=(name,...args)=>execFileSync(join(bin,name),args,{env:{PATH:process.env.PATH,LANG:'C'}});
 const password=uuid(),port=40000+Math.floor(Math.random()*15000);
 fs.writeFileSync(dir+'/password',password,{mode:0o600});
 run('initdb','--pwfile='+dir+'/password','-D',dir+'/db','-U','postgres','--no-locale','-E','UTF8','--auth-local=trust','--auth-host=scram-sha-256');
 run('pg_ctl','-D',dir+'/db','-l',dir+'/db.log','-o',"-c listen_addresses=127.0.0.1 -k '' -p "+port,'-w','start');
 const connect=async database=>{
   const c=new Client({host:"127.0.0.1",port,password,user:'postgres',database,ssl:false});
   await c.connect();return c;
 };
 let db;
 t.after(async()=>{await db?.end();run('pg_ctl','-D',dir+'/db','-m','fast','-w','stop');fs.rmSync(dir,{recursive:true});});
 const admin=await connect('postgres');
 await admin.query('create database sbuild_integration');await admin.end();
 db=await connect('sbuild_integration');
 return {db,connect:()=>connect("sbuild_integration")};
}

const roots=`work_photo_subject_requirements client_report_charge_project_scope client_snapshot_owner_scope work_report_history submitted_report_issue client_operation_project_scope client_receipt_png_privacy
 worker_production_finance customer_snapshot_access preapproval_individual_worker_rate work_report_creation_overrides
 work_report_description_corrections work_report_quantity_corrections client_report_expense_evidence`.trim().split(/\s+/);
async function reconstruct(query,dir,seed){
 const checks=file(join(dir,'SHA256SUMS'));
 for(const name of ['platform.synthetic.sql','app-schema.reconstructed.sql','storage-policies.snapshot.sql','verify-baseline.sql']){
  const sql=file(join(dir,name));
  const digest=require('node:crypto').createHash('sha256').update(sql).digest('hex');
  assert.ok(checks.split('\n').some(line=>line.startsWith(digest)&&line.endsWith(' '+name)));
  await query(sql);
 }
 await seed();
 const plan=JSON.parse(file('supabase/staging-plan.json')).schema;
 const ordered=new Set();
 function add(path){
  if(ordered.has(path))return;
  const entry=plan.find(e=>e.file===path);
  assert.ok(entry,path);
  entry.after.forEach(add);
  ordered.add(path);
 }
 roots.forEach(n=>add('staged/'+n+'.sql'));
 for(const path of ordered){
  try{await query(file('supabase/'+path))}catch(e){throw Error(path+' '+e.message)}
 }
 return ordered.size;
}

test('Finance integration | returned volume, private evidence, independent payroll and issued v2 report',async t=>{
 const {db}=await temporaryDb(t);
 const query=(sql,args)=>db.query(sql,args);
 const one=async(sql,args)=>Object.values((await query(sql,args)).rows[0])[0];
 assert.match(await one('show server_version'),/^17\./);
 const {financeMigration}=await import('../scripts/finance-candidate.mjs');
 const candidate=financeMigration();
 const [owner,worker,foreman,accountant,next,p,z,item,request,operation,charge,expense,draft,old]=Array.from({length:14},()=>uuid());
 const users=[owner,worker,foreman,accountant,next];
 const seed=async()=>{
 await query("insert into auth.users(id,email) select id,id||'@example.invalid' from unnest($1::uuid[]) id",[users]);
 await query("insert into public.sbuild_profiles(user_id,full_name,role,active) select id,role,role,true from unnest($1::uuid[],$2::text[]) t(id,role)",[users,['owner','worker','foreman','worker','worker']]);
 await query("insert into public.sbuild_projects(id,name) values($1,'Synthetic')",[p]);
 await query("insert into public.sbuild_work_reports(id,project_id,worker_id,work_date,description,unit,quantity,worker_rate,client_rate,status) values($1,$2,$3,'2020-01-06','Historic','m',1,0,44.72,'owner_approved')",[old,p,worker]);
 };
 if(process.env.FINANCE_BASELINE)t.diagnostic('Reconstructed app schema, canonical prerequisites: '+await reconstruct(query,process.env.FINANCE_BASELINE,seed));
 else await portable(query,seed);
 await query('insert into public.sbuild_project_members(project_id,user_id) select $1,unnest($2::uuid[])',[p,users.slice(1)]);
 await query("insert into public.sbuild_zones(id,project_id,name,kind) values($1,$2,'Level 1','floor')",[z,p]);
 await query("insert into public.sbuild_estimate_items(id,project_id,zone_id,description,unit,quantity,status) values($1,$2,$3,'Install','m',2,'approved')",[item,p,z]);
 await query("insert into sbuild_private.payroll_project_access values($1,$2,'accountant')",[p,accountant]);
 const today=await one("select to_char(timezone('Europe/Kyiv',now()),'YYYY-MM-DD')");
 const day=await one("select to_char(date_trunc('week',timezone('Europe/Kyiv',now()))-interval '14 days','YYYY-MM-DD')");
 await query("insert into public.sbuild_client_report_snapshots(project_id,week_start,report) values($1,'2020-01-06',$2)",[p,{knownTotal:4472,unpricedCount:0,groups:[]}]);
 const history=()=>one(`select jsonb_build_array(to_jsonb(r),to_jsonb(s)) from public.sbuild_work_reports r
   join public.sbuild_client_report_snapshots s using(project_id) where r.id=$1 and s.week_start='2020-01-06'`,[old]);
 const before=await history();
 await query(candidate);
 assert.deepEqual(await history(),before);
 await assert.rejects(query(candidate),/Absent or changed canonical function|Existing finance object/);
 await query('rollback');
 assert.equal(await one("select has_function_privilege('anon','public.sbuild_volume_photos(uuid,uuid)','execute')"),false);
 assert.equal(await one("select has_table_privilege('authenticated','sbuild_private.volume_attachments','SELECT,INSERT,UPDATE,DELETE')"),false);
 const actor=async id=>{await query('set role authenticated');await query("select set_config('request.jwt.claim.sub',$1,false)",[id])};
 const deny=(promise,code='42501')=>assert.rejects(promise,{code});
 await actor(owner);
 await deny(one("select public.sbuild_confirm_price($1,$2,$3,'client',44.73,false,0)",[uuid(),p,old]),'23514');
 const historical=await one("select public.sbuild_client_price_review($1,'2020-01-06','2020-01-12')",[p]);
 assert.equal(historical.reviewedPrices[0].rate,null);
 await one("select public.sbuild_set_estimate_fixed_worker_rate($1,$2,$3,17.35,'Fixed')",[uuid(),p,item]);
 await one("select public.sbuild_enable_client_operations($1,$2)",[p,day]);
 await actor(worker);
 const [line]=await one('select public.sbuild_submit_work_report_with_issue($1,$2,$3,$4,$5,$6)',[p,request,z,day,
  JSON.stringify([{description:'Install',unit:'m',quantity:1.25,estimate_item_id:item,worker_rate:null,client_rate:null}]),
  {title:'Synthetic issue',description:'Internal only'}]);
 const jpeg=file('tests/sql/finance-photo.b64').trim();
 const stage=(type,id=draft)=>one('select public.sbuild_stage_volume_photo($1,$2,$3,1,$4,$5,$6)',[id,p,line,type,jpeg,type==='hidden_before_close'?'waterproofing':null]);
 await deny(stage('hidden_recheck',uuid()),'23514');
 assert.equal(await stage('hidden_before_close'),draft);
 await actor(next);
 const photos=()=>one('select public.sbuild_volume_photos($1,$2)',[p,draft]);
 assert.deepEqual(await photos(),[]);await deny(stage('before',uuid()));
 await actor(owner);
 const price=(side,rate,rev)=>one('select public.sbuild_confirm_price($1,$2,$3,$4,$5,false,$6)',[uuid(),p,line,side,rate,rev]);
 await price('worker',17.35,1);await price('client',27.21,1);
 const block=flag=>one("select public.sbuild_set_project_submission_block($1,$2,$3,'project_issue',$4,'Rollback')",[uuid(),p,worker,flag]);
 await block(true);
 await actor(worker);
 const transfer=()=>one('select public.sbuild_transfer_volumes($1,$2,1)',[p,request]);
 await deny(transfer());
 assert.equal((await photos())[0].report,null);
 await query('reset role');
 for(const table of ['public.sbuild_work_reports','sbuild_private.work_report_receipts','public.sbuild_work_report_history']){
  assert.equal(await one('select count(*) from '+table+' where '+(table.endsWith('reports')?'id':'report_id')+'=$1',[line]),'0');
 }
 await actor(owner);await block(false);await actor(worker);
 assert.deepEqual(await transfer(),[line]);assert.deepEqual(await transfer(),[line]);
 const [saved]=await photos();assert.equal(saved.report,line);assert.equal(saved.jpeg.replace(/\s/g,''),jpeg);
 const path=id=>p+'/'+line+'/'+id+'.jpg';
 const upload=id=>query(`insert into storage.objects(bucket_id,name,owner_id,metadata)
 values('sbuild-work-photos',$1,auth.uid()::text,$2)`,[path(id),{size:Buffer.from(jpeg,'base64').length,mimetype:'image/jpeg'}]);
 const register=()=>one('select public.sbuild_register_volume_photo($1,$2)',[p,draft]);
 await deny(register(),'23514');
 const {registerDraft}=await import('../modules/volume-photos.js');
 let object;
 const storage={
   async upload(key,blob,options){
    assert.equal(options.upsert,false);assert.equal(key,path(draft));
    if(object)return {error:'duplicate'};
    await upload(draft);object=blob;
    return {error:'response lost'};
   },
   async download(key){assert.equal(key,path(draft));return {data:object}}
 };
 const adapter={storage:{from:bucket=>{assert.equal(bucket,'sbuild-work-photos');return storage}},
   rpc:async(name,args)=>{
    assert.deepEqual(args,{p_project:p,p_id:draft});
    assert.ok(['sbuild_volume_photos','sbuild_register_volume_photo'].includes(name));
    return {data:name==='sbuild_volume_photos'?await photos():await register()};
   }};
 const proof=await registerDraft(adapter,p,saved,()=>true);
 assert.ok(proof);assert.equal(await register(),proof);
 await actor(foreman);
 assert.equal(await one("select public.sbuild_return_work_report($1,'Check length')",[line]),true);
 await actor(next);
 assert.equal(await one("select public.sbuild_resubmit_work_report($1,'Other',1.5)",[line]),false);
 await actor(worker);
 assert.equal(await one("select public.sbuild_resubmit_work_report($1,'Install',1.5)",[line]),true);
 for(const type of ['before','during','after']){
   const id=uuid();await upload(id);await one("select public.sbuild_register_work_photo($1,$2,$3,'')",[line,path(id),type]);
 }
 await actor(owner);
 await deny(one("select public.sbuild_set_preapproval_worker_report_rate($1,$2,$3,17.35,18,'Invalid')",[p,line,uuid()]),'23514');
 await one('select public.sbuild_set_work_photo_requirements($1,true,true,true,true)',[line]);
 await one("select public.sbuild_set_work_photo_subject_requirements($1,array['waterproofing'])",[line]);
 const task=await one("insert into public.sbuild_work_assignments(project_id,zone_id,assigned_to,title) values($1,$2,$3,'Inspect') returning id",[p,z,next]);
 await one('select public.sbuild_assign_work_photo_recheck($1,$2)',[line,task]);
 await actor(foreman);
 await query("update public.sbuild_work_reports set status='foreman_approved',foreman_approved_by=auth.uid() where id=$1",[line]);
 await actor(next);const again=uuid();await upload(again);
 const recheck=await one("select public.sbuild_submit_work_photo_recheck($1,$2,'Checked')",[line,path(again)]);
 await actor(owner);
 const finalize=()=>one('select public.sbuild_finalize_work_report($1)',[line]);
 await deny(finalize(),'23514');
 await one("select public.sbuild_review_work_photo_recheck($1,$2,true,'Accepted')",[line,recheck]);
 assert.equal(await finalize(),true);
 await deny(price('worker',18,0),'23514');
 const payroll=(rev,d)=>one("select public.sbuild_review_weekly_payroll($1,$2,$3,$4,$5,'Checked')",[p,worker,day,rev,d]);
 const close=()=>query("select public.sbuild_close_client_operation($1,$2,$3,'Install',1.5,'m',$4)",[operation,p,z,[line]]);
 await deny(close(),'23514');
 await price('worker',17.35,0);await price('client',27.21,0);
 await close();
 await actor(accountant);assert.equal(await payroll(0,'account_review'),1);
 await actor(owner);assert.equal(await payroll(1,'approve'),2);
 const pay=()=>one('select public.sbuild_record_weekly_payout($1,$2,$3)',[p,worker,day]);
 assert.equal(await pay(),await pay());
 await query("insert into public.sbuild_client_report_charges(id,project_id,charge_date,kind,description,amount_cents) values($1,$2,$3,'material','Cable',1234)",[charge,p,today]);
 await query('reset role');
 await query("insert into public.sbuild_expenses(id,project_id,description,amount,receipt_path,incurred_on,document_type) values($1,$2,'Cable',12.34,$3,$4,'receipt')",[expense,p,p+'/cable.jpg',today]);
 await actor(owner);
 const receipt={receipt_id:expense,image_base64:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYGAAAAAEAAH2FzhVAAAAAElFTkSuQmCC'};
 const publish=(rows=[receipt])=>one("select public.sbuild_publish_client_operation_v2($1,$2,$2,$3,$4,'Assembly')",[operation,today,[charge],JSON.stringify(rows)]);
 await deny(publish(),'23514');
 await actor(accountant);await one('select public.sbuild_review_client_operation($1)',[operation]);
 await actor(owner);
 await deny(publish([receipt,receipt]),'23505');
 const published=name=>query('select * from public.sbuild_client_operation_'+name+'($1,$2,$2)',[p,today]).then(r=>r.rows);
 assert.deepEqual(await published('lines'),[]);assert.deepEqual(await published('charges'),[]);
 assert.equal(await publish(),true);assert.equal(await publish(),false);
 const report=await one('select public.sbuild_issue_client_report_identity($1,$2,$2,$3,null,true)',[p,today,uuid()]);
 const context=await one('select public.sbuild_client_report_expense_evidence_context($1,$2)',[p,report]);
 const version=context.expenses[0].sourceVersion;
 const confirm=id=>one("select public.sbuild_confirm_client_report_expense_evidence($1,$2,$3,$4,$5,'UAH',null,$6,true)",[p,report,charge,expense,version,id]);
 const link=uuid();assert.equal(await confirm(link),link);assert.equal(await confirm(link),link);await deny(confirm(uuid()),'23505');
 const lines=await published('lines'),charges=await published('charges');
 const publicPhotos=await published('photos');
 assert.equal(publicPhotos.length,4);
 assert.ok(publicPhotos.some(x=>x.storage_path===path(draft)&&x.stage==='hidden_before_close'));
 assert.equal(lines.length,1);assert.equal(charges.length,1);
 assert.equal(Number(lines[0].subtotal),4082);assert.equal(Number(charges[0].subtotal),1234);
 for(const name of ['documents','receipts','work_types','dimensions','headings'])assert.equal((await published(name)).length,1);
 assert.doesNotMatch(JSON.stringify([lines,charges]),/17\.35|worker|Internal only/);
 await query('reset role');
 assert.equal(await one('select count(*) from sbuild_private.client_report_expense_evidence'),'1');
 assert.equal(await one('select count(*) from public.sbuild_work_report_return_events where report_id=$1',[line]),'2');
 assert.equal(await one('select count(*) from public.sbuild_work_photos where report_id=$1',[line]),'5');
 assert.equal(await one('select photo_id from sbuild_private.volume_attachments where report_id=$1',[line]),proof);
 assert.equal(await one('select count(*) from public.sbuild_issues'),'1');
 assert.equal(await one('select count(*) from public.sbuild_weekly_payouts'),'1');
 assert.equal(Number(await one('select amount from public.sbuild_weekly_payouts')),26.03);
 assert.deepEqual(await history(),before);
 t.diagnostic('Rollback intact. 1 issue, 5 photos including independent accepted recheck, 1 payout 26.03, 1 line 40.82 + 1 charge 12.34 = 53.16 UAH, 1 receipt link. Historical rates and snapshot unchanged.');
});

// Public CI uses only repository fixtures, never an uploaded schema archive.
async function portable(query,seed){
 const fixture=name=>query(file('tests/sql/'+name+'-fixture.sql'));
 const stage=async names=>{for(const name of names.trim().split(/\s+/))await query(staged(name))};
 await fixture('work-assignments');
 await query('create role service_role; create table auth.users(id uuid primary key,email text)');
 await stage('work_assignments zone_hierarchy');
 await fixture('photo-requirements');
 await fixture('work-photo-evidence');
 await fixture('attendance-payroll');
 await fixture('work-report-final-delegation');
 await fixture('submitted-report-issue');
 // Reuse the repository's cross-bucket fixture without its payroll stub.
 const storage=file('tests/sql/hidden-evidence-report-fixture.sql').match(/create table public\.sbuild_expenses[\s\S]+?grant select on public\.sbuild_projects to authenticated;/);
 assert.ok(storage);
 await query(storage[0]);
 await query(`alter table public.sbuild_projects add column name text,add column status text default 'active';
 alter table public.sbuild_work_reports alter worker_rate set default 0,alter worker_rate set not null,
 add column client_rate numeric not null default 0,add column description text,add column unit text,add column catalog_id uuid;
 create table public.sbuild_estimate_items(id uuid primary key,project_id uuid,zone_id uuid,catalog_id uuid,
 unit text,description text,quantity numeric,status text);

 alter table public.sbuild_issues add column assigned_to uuid;
 create table public.sbuild_material_requests(id uuid primary key,project_id uuid,requested_by uuid);
 create policy fixture_own_report on public.sbuild_work_reports as restrictive for insert to authenticated
 with check(worker_id=auth.uid() and sbuild_private.can_access_project(project_id) and status='submitted');`);
 await seed();
 await stage(`photo_requirements_control work_photo_evidence work_photo_subjects work_photo_subject_requirements work_photo_rechecks work_photo_during_requirement
 work_report_final_delegation work_report_estimate_limits attendance_weekly_payroll brigade_pay weekly_payroll_review
 private_receipts client_report_snapshots work_report_client_rates work_report_returns work_report_history
 work_report_submit_once work_report_creation_overrides work_report_description_corrections work_report_quantity_corrections
 estimate_fixed_worker_rates preapproval_individual_worker_rate worker_production_finance customer_snapshot_access
 project_issue_assignment project_submission_overrides submitted_report_issue client_report_charges client_report_charge_project_scope client_snapshot_owner_scope
 client_operation_publication client_operation_attachments client_operation_headings client_operation_dimensions
 client_operation_document_types client_operation_work_types client_operation_project_scope client_receipt_png_privacy
 client_report_predecessor client_report_identity_context client_report_expense_evidence`);
}
