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
 run('initdb','-D',dir+'/db','-U','postgres','--no-locale','-E','UTF8','--auth-local=trust','--auth-host=reject');
 run('pg_ctl','-D',dir+'/db','-l',dir+'/db.log','-o',"-c listen_addresses='' -k "+dir,'-w','start');
 const connect=async database=>{
   const c=new Client({host:dir,port:5432,user:'postgres',database,ssl:false});
   await c.connect();return c;
 };
 let db;
 t.after(async()=>{await db?.end();run('pg_ctl','-D',dir+'/db','-m','fast','-w','stop');fs.rmSync(dir,{recursive:true});});
 const admin=await connect('postgres');
 await admin.query('create database sbuild_pricing_test');await admin.end();
 db=await connect('sbuild_pricing_test');
 return db;
}

test('pricing gate • original snapshot fixture skips missing and captures once after pricing',async t=>{
 const db=await temporaryDb(t);
 for(const f of ['tests/sql/work-assignments-fixture','tests/sql/client-report-snapshot-fixture','supabase/staged/client_report_snapshots','tests/sql/client-report-snapshot','supabase/staged/client_report_charges','tests/sql/client-report-charges']){
   const sql=file(f+'.sql');
   // Only the changed capture transaction, excluding the unrelated wall example.
   await db.query(f==='tests/sql/client-report-snapshot'?sql.split('-- Two approved pieces')[0]:sql);
 }
});

test('PG17 • price evidence, legacy constraints, retries, mixed payroll, immutable snapshots and publication',async t=>{
 const db=await temporaryDb(t);
 const query=(sql,args)=>db.query(sql,args);
 const first=async(sql,args)=>(await query(sql,args)).rows[0];
 const one=async(sql,args)=>Object.values(await first(sql,args))[0];
 const v=await one('show server_version');assert.match(v,/^17\./);t.diagnostic(v+' private Unix socket');
 await query(file('tests/sql/work-assignments-fixture.sql'));
 await query('create role service_role; create table public.sbuild_audit_log(actor_id uuid,entity_table text,entity_id uuid,action text,details jsonb)');
 await query(file('tests/sql/attendance-payroll-fixture.sql'));
 await query(`alter table public.sbuild_projects add column name text default 'Synthetic',add column status text default 'active';
   alter table public.sbuild_work_reports alter worker_rate set default 0,alter worker_rate set not null,
   add column client_rate numeric not null default 0,add column description text,add column unit text,
   add column catalog_id uuid,add column estimate_item_id uuid;
   create table public.sbuild_work_photos(report_id uuid,project_id uuid,stage text,storage_path text);`);
 for(const name of ['work_report_submit_once','attendance_weekly_payroll','client_report_snapshots','worker_production_finance','customer_snapshot_access'])await query(staged(name));
 const {financeCandidate}=await import('../scripts/finance-candidate.mjs');
 const [owner,worker,p,z,op,d1,d2]=Array.from({length:7},()=>uuid());
 const actor=id=>query("select set_config('request.jwt.claim.sub',$1,false)",[id]);
 await query("insert into public.sbuild_profiles values($1,'Owner','owner',true),($2,'Worker','worker',true)",[owner,worker]);
 await query('insert into public.sbuild_projects(id) values($1)',[p]);
 await query('insert into public.sbuild_project_members values($1,$2)',[p,worker]);
 await query("insert into public.sbuild_zones(id,project_id,name) values($1,$2,'Zone')",[z,p]);
 const day='2024-01-01';
 const priced=uuid(),zero=uuid();
 await query(`insert into public.sbuild_work_reports(id,project_id,zone_id,worker_id,status,work_date,quantity,unit,description,worker_rate,client_rate)
 values($1,$2,$3,$4,'owner_approved','2024-01-01',2,'m','Known',555,17.25),
 ($5,$2,$3,$4,'owner_approved','2024-01-01',1,'m','Zero',0,0)`,[priced,p,z,worker,zero]);
 const history=()=>one("select jsonb_agg(to_jsonb(r) order by id) from public.sbuild_work_reports r");
 const before=await history();
 const snapshot=()=>one('select public.sbuild_capture_client_report_week($1,$2)',[day,p]);
 const pay=()=>one('select sbuild_private.record_weekly_payout($1,$2,$3)',[p,worker,day]);
 const approve=(id,line,side,rate)=>one('select sbuild_private.confirm_work_price($1,$2,$3,$4,$5)',[id,p,line,side,rate]);
 const check=code=>({code});
 await query(financeCandidate({brigade:false,operations:false}));
 await actor(worker);
 await assert.rejects(approve(d1,zero,'worker',0),check('42501'));
 await actor(owner);
 assert.equal(await snapshot(),'0');
 await assert.rejects(pay(),check('23514'));
 await approve(uuid(),priced,'client',17.25);
 await approve(uuid(),priced,'worker',555);
 assert.equal(await snapshot(),'0');
 assert.equal(await approve(d2,zero,'client',0),d2);
 assert.equal(await approve(d2,zero,'client',0),d2);
 await assert.rejects(pay(),check('23514'));
 assert.equal(await snapshot(),'1');
 const archive=()=>one("select report from public.sbuild_client_report_snapshots where week_start='2024-01-01'");
 const saved=await archive();
 const client=uuid();
 await query("insert into public.sbuild_profiles values($1,'Client','client',true)",[client]);
 await query('insert into public.sbuild_project_members values($1,$2)',[p,client]);
 const share=(week,allowed)=>query('select public.sbuild_set_customer_snapshot_access($1,$2,$3,$4)',[p,week,client,allowed]);
 await share(day,true);
 await query("insert into public.sbuild_client_report_snapshots(project_id,week_start,report) values($1,'2023-12-25',$2)",[p,{knownTotal:3450,unpricedCount:1,groups:[['A',[{subtotal:null}]]]}]);
 await assert.rejects(share('2023-12-25',true),check('23514'));
 await share('2023-12-25',false);
 assert.equal(saved.knownTotal,3450);assert.equal(saved.unpricedCount,0);
 assert.doesNotMatch(JSON.stringify(saved),/555|worker_rate|client_rate/);
 assert.equal(await snapshot(),'0');
 assert.equal(await approve(d1,zero,'worker',0),d1);
 const payout=await pay();assert.equal(await pay(),payout);
 assert.equal(Number(await one('select amount from public.sbuild_weekly_payouts')),1110);
 assert.deepEqual(await history(),before);
 t.diagnostic('Two independent zero confirmations. Payout 1110 once, archived client 34.50 once, source rows unchanged.');
 // Exercise the later brigade and client-operation overrides on a distinct fresh schema state.
 await query(staged('brigade_pay').split('create function sbuild_private.create_brigade_team')[0]+'commit;');
 await query(staged('client_operation_publication'));
 const patch=financeCandidate();
 await query('begin;'+patch.slice(patch.indexOf('create or replace function public.sbuild_submit_work_reports_once')));
 await query("insert into public.sbuild_work_reports(id,project_id,zone_id,worker_id,status,work_date,quantity,unit,description,worker_rate,client_rate) values($1,$2,$3,$4,'owner_approved','2024-01-08',1,'m','Pending approval',25,125)",[op,p,z,worker]);
 await approve(uuid(),op,'worker',25);
 const newBefore=await history();
 await actor(worker);
 const request=uuid(), row={description:'Pending',quantity:2.5,unit:'m',worker_rate:null,client_rate:0};
 const submit=(m)=>one("select public.sbuild_submit_work_reports_once($1,$2,$3,'2024-01-08',$4)",[p,request,z,JSON.stringify([m])]);
 const ids=await submit(row);
 assert.deepEqual(await submit(row),ids);
 await assert.rejects(submit({...row,quantity:1}),check('22023'));
 await assert.rejects(submit({...row,worker_rate:0}),check('22023'));
 const state=()=>first('select * from sbuild_private.volume_price_state');
 assert.equal((await state()).worker_price_status,'undefined');
 assert.equal((await state()).client_price_status,'proposed');
 assert.equal((await state()).worker_rate,null);
 await assert.rejects(query('select sbuild_private.confirm_work_price($1,$2,$3,$4,$5)',[uuid(),p,ids[0],'worker',10]),check('42501'));
 const preview=()=>one("select public.sbuild_client_price_review($1,'2024-01-08','2024-01-14')",[p]);
 await assert.rejects(preview(),check('42501'));
 await actor(owner);
 const summary=await first("select * from public.sbuild_worker_production_finance($1,'2024-01-08','2024-01-14')",[p]);
 assert.equal(summary.missing_rate_count,'1');
 assert.equal(Number(summary.known_gross),25);
 const draft=await preview();assert.equal(draft.pending[0].quantity,2.5);
 assert.deepEqual(draft.reviewedPrices,[{id:op,rate:null,quantity:1}]);
 assert.doesNotMatch(JSON.stringify(draft),/worker_rate|client_rate|actor/);
 await approve(uuid(),ids[0],'client',0);
 assert.equal((await state()).client_price_status,'approved');
 assert.equal((await state()).worker_price_status,'undefined');
 assert.equal(await one("select public.sbuild_capture_client_report_week('2024-01-08',$1)",[p]),'0');
 await assert.rejects(one("select sbuild_private.record_weekly_payout($1,$2,'2024-01-08')",[p,worker]),check('23514'));
 assert.deepEqual(await archive(),saved);
 await query("insert into sbuild_private.client_operation_cutovers(project_id,start_day,enabled_by) values($1,'2024-01-08',$2)",[p,owner]);
 await assert.rejects(one("select public.sbuild_close_client_operation($1,$2,$3,'Pending',1,'m',$4)",[uuid(),p,z,[op]]),check('23514'));
 await approve(uuid(),op,'client',125);
 await query("select public.sbuild_close_client_operation($1,$2,$3,'Test',1,'m',$4)",[op,p,z,[op]]);
 await query("update sbuild_private.client_operations set reviewed_at='2024-01-09',reviewed_by=$1 where id=$2",[worker,op]);
 await assert.rejects(one("select public.sbuild_publish_client_operation($1,'2024-01-08','2024-01-14')",[op]),check('23514'));
 assert.equal(await one('select count(*) from sbuild_private.client_operation_publications'),'0');
 assert.deepEqual(await history(),newBefore);
 const line=uuid(),final=uuid();
 await query("insert into public.sbuild_work_reports(id,project_id,zone_id,worker_id,status,work_date,quantity,unit,description,worker_rate,client_rate) values($1,$2,$3,$4,'owner_approved','2024-01-15',2,'m','Complete',555,2.01)",[line,p,z,worker]);
 await approve(uuid(),line,'client',2.01);
 await query("select public.sbuild_close_client_operation($1,$2,$3,'Complete',2,'m',$4)",[final,p,z,[line]]);
 await query("update sbuild_private.client_operations set reviewed_at='2024-01-16',reviewed_by=$1 where id=$2",[worker,final]);
 const publish=()=>one("select public.sbuild_publish_client_operation($1,'2024-01-15','2024-01-21')",[final]);
 assert.equal(await publish(),true);assert.equal(await publish(),false);
 assert.equal(await one('select subtotal from sbuild_private.client_operations where id=$1',[final]),'402');
 t.diagnostic('Priced operation 4.02 published once. Owner rate projection checked against exact quantities.');
 t.diagnostic('Missing rate remains NULL in isolated volume storage. Mixed publication blocked. Legacy history and snapshots intact.');
});
