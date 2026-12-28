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
 const dir=fs.mkdtempSync('/tmp/sbuild-access-');
 const bin=process.env.TEST_PG_BIN;
 const run=(name,...args)=>execFileSync(join(bin,name),args,{env:{PATH:process.env.PATH,LANG:'C'}});
 run('initdb','-D',dir+'/db','-U','postgres','--no-locale','-E','UTF8','--auth-local=trust','--auth-host=reject');
 run('pg_ctl','-D',dir+'/db','-l',dir+'/db.log','-o',"-c listen_addresses='' -k "+dir,'-w','start');
 const connect=async database=>{
   const c=new Client({host:dir,port:5432,user:'postgres',database,ssl:false});
   await c.connect();return c;
 };
 let db; const sessions=[];
 t.after(async()=>{await Promise.all(sessions.map(c=>c.end()));await db?.end();run('pg_ctl','-D',dir+'/db','-m','fast','-w','stop');fs.rmSync(dir,{recursive:true});});
 const admin=await connect('postgres');
 await admin.query('create database sbuild_access_test');await admin.end();
 db=await connect('sbuild_access_test');
 return {dir,db,open:async()=>{const c=await connect("sbuild_access_test");sessions.push(c);return c;}};
}
const {spawn}=require('node:child_process');
const {randomBytes,createHmac}=require('node:crypto');
const {request}=require('node:http');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
test('reviewed S-BUILD routes through PostgREST and PG17',async t=>{
 const {dir,db,open}=await temporaryDb(t);
 for(const sql of [file('tests/access-fixture.sql'),file('tests/access-routes.sql'),
   ...['project_membership_revocation','worker_report_issues','work_assignments','work_instruction_acknowledgement','staff_access_status','staff_nicknames','project_staff_titles'].map(staged),
   ...['preflight','up','routes','enable'].map(k=>file('review/access/'+k+'.sql'))])await db.query(sql);
 const [owner,w,other,foreman,A,B,z,q,q2,i,i2,i3]=Array.from({length:12},()=>uuid());
 for(const [id,role] of [[owner,'owner'],[w,'worker'],[other,'worker'],[foreman,'foreman']])
  await db.query('insert into sbuild_profiles values($1,$2,true,$2)',[id,role]);
 await db.query('insert into sbuild_projects values($1),($2)',[A,B]);
 await db.query('insert into sbuild_project_members values($1,$2),($1,$3)',[A,w,foreman]);
 await db.query("insert into sbuild_admission.requests(project_id,issuer,applicant,state,valid_until,ends_at) values($1,$2,$3,'approved',now(),now()+interval '1 hour')",[A,owner,w]);
 await db.query('insert into sbuild_zones values($1,$2)',[z,A]);
 await db.query("insert into sbuild_questions values($1,$2,$3,'draft'),($4,$5,$3,'draft')",[q,A,w,q2,B]);
 await db.query("insert into sbuild_issues(id,project_id,assigned_to,title) values($1,$2,$3,'mine'),($4,$5,$3,'foreign'),($6,$2,$7,'another')",[i,A,w,i2,B,i3,other]);
 const key=randomBytes(32).toString('hex'),socketPath=dir+'/http';
 const gateway=spawn(process.env.POSTGREST_BIN,[],{env:{
  PGRST_DB_URI:'postgresql://authenticator@/sbuild_access_test?host='+encodeURIComponent(dir),
  PGRST_DB_ANON_ROLE:'anon',PGRST_JWT_SECRET:key,PGRST_SERVER_UNIX_SOCKET:socketPath,
  PGRST_SERVER_HOST:'127.0.0.1',PGRST_DB_POOL:'1',PGRST_DB_POOL_ACQUISITION_TIMEOUT:'3'
 },stdio:['ignore','ignore','pipe']});
 let log='';gateway.stderr.on('data',b=>log+=b);
 const token=id=>{
  const part=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
  const msg=part({alg:'HS256',typ:'JWT'})+'.'+part({role:'authenticated',sub:id,exp:Math.floor(Date.now()/1000)+180});
  return msg+'.'+createHmac('sha256',key).update(msg).digest('base64url');
 };
 const tokens=new Map([owner,w,other,foreman].map(id=>[id,token(id)]));
 async function api(id,path,body,method=body?'POST':'GET',status=200){
  const {code,data}=await new Promise((resolve,reject)=>{
   const req=request({socketPath,path:'/'+path,method,headers:{Authorization:'Bearer '+tokens.get(id),'Content-Type':'application/json',Prefer:'return=representation'}},res=>{
    let s='';res.on('data',b=>s+=b);res.on('end',()=>resolve({code:res.statusCode,data:s?JSON.parse(s):null}));
   });req.on('error',reject);req.end(body?JSON.stringify(body):undefined);
  });
  assert.equal(code,status,path+' '+JSON.stringify(data));return data;
 }
 const rpc=(id,name,args,status=200)=>api(id,'rpc/sbuild_'+name,args,'POST',status);
 const issues=(id,p,status)=>rpc(id,'worker_report_issues',{p_project_id:p},status);
 const resolve=(id,p,x,status,note='fixed')=>rpc(id,'worker_resolve_report_issue',{p_project_id:p,p_issue_id:x,p_resolution:note},status);
 try{
  for(let n=0;n<100&&!log.includes('Schema cache loaded');n++)await pause(40);
  assert(fs.existsSync(socketPath),log);
  assert.deepEqual(await issues(w,A),[{id:i,title:'mine',status:'open'}]);
  assert.deepEqual(await issues(w,B),[]);
  assert.deepEqual(await issues(foreman,A),[]);
  await resolve(foreman,A,i,403);await resolve(w,A,i3,403);await resolve(w,B,i2,403);await resolve(w,A,i2,403);
  await resolve(w,A,i,400,' ');
  assert.equal(await resolve(w,A,i),i);
  await rpc(w,'work_assignment_roster',{p_project_id:A},403);
  await rpc(w,'set_staff_active',{p_operation_id:uuid(),p_member_id:other,p_active:false,p_reason:'Synthetic'},403);
  t.diagnostic('worker list and resolve, role, wrong assignee, wrong project, invalid note, blocked RPC');
  await rpc(other,'set_my_staff_nickname',{p_nickname:'synthetic'});
  const add={p_project_id:A,p_nickname:'synthetic',p_confirm_member:other};
  await rpc(foreman,'add_project_staff_by_nickname',add,403);
  assert.equal(await rpc(owner,'add_project_staff_by_nickname',add),other);
  const title={p_project_id:A,p_operation_id:uuid(),p_member_id:other,p_title:'Fixture',p_reason:'Synthetic'};
  await rpc(foreman,'set_project_staff_title',title,403);
  assert.equal(await rpc(owner,'set_project_staff_title',title),title.p_operation_id);
  assert.ok((await api(owner,'rpc/sbuild_staff_access_roster?p_project_id='+A)).some(x=>x.member_id===other));
  assert.ok((await rpc(owner,'project_revocation_candidates',{p_project_id:A})).some(x=>x.member_id===w));
  const active=flag=>({p_operation_id:uuid(),p_member_id:w,p_active:flag,p_reason:'synthetic'});
  await rpc(foreman,'set_staff_active',active(false),403);
  for(const flag of [false,true]){
   const args=active(flag);assert.equal(await rpc(owner,'set_staff_active',args),args.p_operation_id);
   if(!flag)await issues(w,A,403);
  }
  assert.deepEqual(await api(w,'sbuild_profiles?user_id=eq.'+w,{role:'owner'},'PATCH'),[]);
  const projects='sbuild_projects?select=id,name,address,status,created_at&order=id&limit=100';
  assert.deepEqual((await api(w,projects)).map(x=>x.id),[A]);
  const [task]=await api(owner,'sbuild_work_assignments',{project_id:A,zone_id:z,assigned_to:w,title:'Synthetic',instruction_text:'Read'},'POST',201);
  const nested='sbuild_work_assignments?select=id,status,report:sbuild_work_reports!sbuild_work_assignments_report_id_fkey(status),acknowledgement:sbuild_work_assignment_acknowledgements(acknowledged_at)';
  assert.equal((await api(w,nested))[0].report,null);
  await api(w,'sbuild_work_assignment_acknowledgements',{assignment_id:task.id},'POST',201);
  assert.ok((await api(w,nested))[0].acknowledgement.acknowledged_at);
  const [started]=await api(w,'sbuild_work_assignments?id=eq.'+task.id,{status:'in_progress',report_id:null},'PATCH');
  assert.equal(started.status,'in_progress');
  t.diagnostic('owner nickname add, suspension and restoration, nested assignment, acknowledgement and progress');
  const c=await open();
  await c.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:w})]);
  await c.query('set role authenticated');
  await assert.rejects(c.query("insert into storage.objects values('sbuild-receipts',$1)",[A+'/file']),{code:'42501'});
  await assert.rejects(c.query("insert into storage.objects values('sbuild-work-photos',$1)",[B+'/file']),{code:'42501'});
  const objects=async()=> (await c.query('select name from storage.objects order by name')).rows.map(x=>x.name);
  for(const p of [A,B])for(const bucket of ['sbuild-project-pdfs','sbuild-work-photos','sbuild-receipts'])
    await db.query('insert into storage.objects values($1,$2)',[bucket,p+'/'+bucket]);
  const media=w+'/'+q+'/file',foreign=w+'/'+q2+'/file';
  const upload=path=>c.query("insert into storage.objects values('sbuild-question-media',$1)",[path]);
  await upload(media);await assert.rejects(upload(foreign),{code:'42501'});
  await db.query("insert into storage.objects values('sbuild-question-media',$1)",[foreign]);
  await db.query('insert into sbuild_question_messages values(gen_random_uuid(),$1,$2),(gen_random_uuid(),$3,$4)',[q,media,q2,foreign]);
  assert.deepEqual(await objects(),[A+'/sbuild-project-pdfs',A+'/sbuild-work-photos',media].sort());
  assert.deepEqual(await api(w,'sbuild_question_messages?select=media_path'),[{media_path:media}]);
  await db.query("update sbuild_admission.requests set ends_at=clock_timestamp()+interval '250 milliseconds'");
  await pause(350);
  assert.deepEqual(await api(w,projects),[]);
  await issues(w,A,403);await resolve(w,A,i,403);await api(w,nested,null,'GET',403);
  assert.deepEqual(await objects(),[]);await assert.rejects(upload(media),{code:'42501'});
  t.diagnostic('four bucket RLS policies, visible question parent, same JWT and SQL connection after deadline');
  const revoke={p_operation_id:uuid(),p_member_id:w,p_project_id:A,p_reason:'synthetic'};
  // Independent active grant for the revocation scenario.
  await db.query("update sbuild_admission.requests set ends_at=now()+interval '1 hour'");
  assert.equal((await api(w,nested)).length,1);
  assert.equal(await rpc(owner,'revoke_project_membership',revoke),revoke.p_operation_id);
  await issues(w,A,403);await resolve(w,A,i,403);assert.deepEqual(await objects(),[]);
  assert.deepEqual(await api(w,projects),[]);
  await db.query("insert into sbuild_project_members values($1,$2)",[B,w]);
  assert.deepEqual((await api(w,projects)).map(x=>x.id),[B]);
  assert.deepEqual(await issues(w,A),[]);
  await resolve(w,A,i,403);
  assert.equal((await issues(w,B))[0].id,i2);
  assert.deepEqual(await api(w,nested),[]);
  assert.deepEqual(await api(w,'sbuild_work_assignment_acknowledgements'),[]);
  assert.deepEqual(await api(w,'sbuild_question_messages?select=question_id'),[{question_id:q2}]);
  assert.deepEqual(await objects(),[B+'/sbuild-project-pdfs',B+'/sbuild-work-photos',foreign].sort());
  await db.query("create function public.sbuild_worker_report_issues(bad text) returns int language sql as $$select 0$$");
  await issues(w,B,403);
  await db.query("drop function public.sbuild_worker_report_issues(text)");
  await db.query(file('review/access/freeze.sql'));
  await issues(w,B,403);
  assert.deepEqual((await api(w,projects)).map(x=>x.id),[B]);
  assert.equal((await db.query('select count(*) from sbuild_work_assignment_acknowledgements')).rows[0].count,'1');
  t.diagnostic('owner revocation, blocked same-token mutation, freeze retains acknowledgement');
 }finally{gateway.kill();}
});
