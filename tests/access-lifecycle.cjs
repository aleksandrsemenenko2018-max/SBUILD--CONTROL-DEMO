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
 return {db,open:async()=>{const c=await connect("sbuild_access_test");sessions.push(c);return c;}};
}
test('access lifecycle with synthetic PG17 identities and Edge handlers',async t=>{
 const {db,open}=await temporaryDb(t);
 const {endpoint}=await import('../supabase/functions/_shared/admission.mjs');
 const A=uuid(),B=uuid(), owner=uuid(),foreman=uuid(),worker=uuid(),accountant=uuid(),client=uuid(),temp=uuid(),newbie=uuid();
 await db.query(file('tests/access-fixture.sql'));
 await db.query(staged('project_membership_revocation'));
 await db.query(file('review/access/inventory.sql'));
 await db.query(file('review/access/up.sql'));
 await db.query(file('review/access/enable.sql'));
 await db.query("insert into sbuild_admission.reviewed_rpc values('/rpc/test_rpc')");
 for(const p of [A,B]){
  await db.query('insert into sbuild_projects values($1)',[p]);
  await db.query("insert into storage.objects values('sbuild-project-pdfs',$1),('sbuild-work-photos',$2)",[p+'/drawing.pdf',p+'/work.jpg']);
 }
 const session=async id=>{
  const c=await open();
  await c.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);
  await c.query('set role authenticated');return c;
 };
 const scalar=async(c,q,...args)=>(await c.query('select '+q+' as value',args)).rows[0].value;
 const call=async(c,b)=>{
  if(b.action!=='approve')return scalar(c,'public.sbuild_access_request($1)',b);
  await c.query('begin');
  try{
   await hook(c,'/rpc/sbuild_access_request');
   const value=await scalar(c,'public.sbuild_access_request($1)',b);
   await c.query('commit');return value;
  }catch(e){await c.query('rollback');throw e;}
 };
 const deny=p=>assert.rejects(p,e=>e.code==='42501');
 const project=(c,p)=>scalar(c,'public.test_rpc($1)',p);
 const count=(c,rel)=>scalar(c,'(select count(*)::int from '+rel+')');
 const hook=async(c,path)=>{
  await scalar(c,"set_config('request.path',$1,false)",path);
  return scalar(c,'public.sbuild_admission_pre_request()');
 };
 for(const [id,role,p] of [[owner,'owner'],[foreman,'foreman',A],[worker,'worker',B],[accountant,'accountant',A],[client,'client',B]]){
  await db.query('insert into sbuild_profiles values($1,$2,true,$2)',[id,role]);
  if(p)await db.query('insert into sbuild_project_members values($1,$2)',[p,id]);
  const c=await session(id);
  assert.equal(await count(c,'sbuild_projects'),p?1:2);
  assert.equal(await project(c,A),!p||p===A);
  assert.equal(await project(c,B),!p||p===B);
  if(p){
   await deny(call(c,{action:'list'}));
   await deny(call(c,{action:'create',role:'worker',project_id:A}));
   assert.equal((await c.query("update sbuild_profiles set role='owner'")).rowCount,0);
   await deny(c.query('insert into sbuild_project_members values($1,$2)',[p===A?B:A,id]));
  }
 }
 t.diagnostic('owner, foreman, worker, accountant, client • project isolation and direct mutation checks');
 const o=await session(owner),s=await session(temp),w=await session(worker),n=await session(newbie);
 const future=()=>new Date(Date.now()+60000).toISOString();
 const create={action:'create',role:'worker',project_id:A};
 const edge=async(c,kind,body,verified=true)=>{
  const env={origin:'https://local.invalid',key:'synthetic',url:'https://api.invalid'};
  const handler=endpoint(kind,env,async(url,opts)=>{
   assert.equal(opts.headers.authorization,'Bearer fixture');
   if(url.endsWith('/auth/v1/user'))return Response.json({id:'fixture'},{status:verified?200:401});
   assert.equal(url,env.url+'/rest/v1/rpc/sbuild_access_request');
   return Response.json({...await call(c,JSON.parse(opts.body).body),internal:'hidden'});
  });
  const response=await handler(new Request('https://local.invalid',{method:'POST',headers:{authorization:'Bearer fixture'},body:JSON.stringify(body)}));
  const data=await response.json();assert(!('internal' in data));return data;
 };
 assert.deepEqual(await edge(o,'invitations',create,false),{error:'Access denied'});
 await deny(call(o,{...create,role:'owner'}));
 await deny(call(o,{...create,ends_at:null}));
 await deny(call(o,{...create,ends_at:'2020-01-01T00:00:00Z'}));
 await deny(s.query('select * from sbuild_admission.requests'));
 const guest=await session(uuid());
 await guest.query(`set request.jwt.claims='{"is_anonymous":true}'`);
 const denied=await call(o,create);
 await deny(call(guest,{action:'redeem',token:denied.token,name:'Guest'}));
 const refused=await call(n,{action:'redeem',name:'Rejected',code:denied.code});
 assert.equal(refused.status,'pending');
 const rejection=(await call(o,{action:'list'})).requests[0];
 assert.equal((await call(o,{action:'reject',request_id:rejection.request_id,user_id:newbie})).status,'rejected');
 assert.equal(await project(n,A),false);
 const issue=await edge(o,'invitations',create);
 const redeem={action:'redeem',name:'Synthetic',token:issue.token};
 await deny(call(n,{...redeem,role:'owner'}));
 const race=await Promise.allSettled([call(n,redeem),call(n,{action:'redeem',name:'Synthetic',code:issue.code})]);
 assert.equal(race.filter(x=>x.status==='fulfilled').length,1);
 assert.equal(await project(n,A),false);
 const decision=async id=>{
  const {requests}=await edge(o,'approvals',{action:'list'});
  const row=requests.find(x=>x.user_id===id);
  assert.equal(row.project_id,A);assert.equal(row.requested_role,'worker');
  return {action:'approve',user_id:id,request_id:row.request_id};
 };
 const d=await decision(newbie);
 await deny(scalar(o,'public.sbuild_access_request($1)',d));
 await deny(call(n,d));
 await deny(call(o,{...d,user_id:client}));
 const other=await session(owner);
 for(const result of await Promise.all([call(o,d),call(other,d)]))assert.equal(result.status,'approved');
 assert.equal(await count(n,'sbuild_project_members'),1);
 assert.equal(await project(n,B),false);
 const duplicate=await call(o,create);
 await deny(call(n,{action:'redeem',name:'Duplicate',token:duplicate.token}));
 const duplicateRequest=(await call(o,{action:'history'})).requests.find(x=>x.status==='issued');
 await call(o,{action:'cancel',request_id:duplicateRequest.request_id});
 const revoke=(id,key)=>scalar(o,"sbuild_revoke_project_membership($1,$2,$3,'Synthetic')",key,A,id);
 const key=uuid();assert.equal(await revoke(newbie,key),key);assert.equal(await revoke(newbie,key),key);
 assert.equal(await project(n,A),false);
 await deny(call(o,d));
 const apply=async(c,id,params)=>{
  const {code}=await call(o,params);
  assert.equal((await edge(c,'invitations',{action:'redeem',name:'Fixture',code})).status,'pending');
  return decision(id);
 };
 const retry=await apply(n,newbie,create);
 await deny(call(o,d));
 assert.equal((await edge(o,'approvals',retry)).status,'approved');
 assert.equal(await project(n,A),true);
 const cancel=await call(o,create);
 const record=(await call(o,{action:'history'})).requests.find(x=>x.status==='issued');
 await call(o,{action:'cancel',request_id:record.request_id});
 await deny(call(s,{action:'redeem',name:'X',code:cancel.code}));
 t.diagnostic('single consumption, parallel approval, revocation replay, stale approval, fresh invitation, cancellation');
 const until=new Date(Date.now()+1800).toISOString();
 for(const [c,id] of [[s,temp],[w,worker]]){
  await call(o,await apply(c,id,{...create,ends_at:until}));
  await hook(c,'/rpc/test_rpc');
  assert.equal(await project(c,A),true);
 }
 await deny(hook(s,'/rpc/unchecked'));
 await deny(hook(s,'/unsafe_view'));
 await hook(s,'/sbuild_projects');
 assert.equal(await count(s,'storage.objects'),2);
 await deny(s.query("insert into storage.objects values('sbuild-project-pdfs',$1)",[B+'/foreign']));
 await db.query('insert into sbuild_history values($1,$2)',[A,temp]);
 assert.equal(await count(s,'sbuild_history'),1);
 await db.query('select pg_sleep(greatest(0,extract(epoch from $1::timestamptz-clock_timestamp()))+0.03)',[until]);
 await deny(hook(s,'/rpc/test_rpc'));
 await hook(s,'/sbuild_profiles');
 assert.equal(await count(s,'sbuild_profiles'),1);
 assert.equal(await project(s,A),false);
 for(const table of ['storage.objects','sbuild_history','sbuild_projects','sbuild_project_members'])assert.equal(await count(s,table),0);
 await deny(s.query("insert into storage.objects values('sbuild-project-pdfs',$1)",[A+'/expired']));
 assert.equal(await project(w,B),true);assert.equal(await project(w,A),false);
 assert.equal(await count(w,'storage.objects'),2);
 assert.equal(await count(o,'sbuild_history'),1);
 assert.equal((await call(o,{action:'history'})).requests.filter(r=>r.status==='expired').length,2);
 await call(o,await apply(s,temp,{...create,ends_at:future()}));
 assert.equal(await project(s,A),true);
 await db.query(file('review/access/freeze.sql'));
 await deny(call(o,create));assert.equal(await project(s,A),false);assert.equal(await project(w,B),true);
 assert.equal(await count(o,'sbuild_history'),1);
 t.diagnostic('same-session expiry, direct file read/write, permanent membership, history, re-entry, emergency freeze');
});
