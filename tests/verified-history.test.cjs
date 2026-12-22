const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');

const id = n=>'20000000-0000-4000-8000-'+String(n).padStart(12,'0');
const [project,owner,worker,draft] = [1,2,3,4].map(id);
const pdfSha256 = createHash('sha256').update(fs.readFileSync(join(__dirname,'fixtures/graphic-plan.pdf'))).digest('hex');

// The general browser suite has no PostgreSQL dependency. A configured PG run
// must fail, rather than skip, if its driver is missing.
let skip = false;
if (!process.env.TEST_PG_BIN) {
  try { require.resolve('pg'); } catch { skip = 'Install pg and supply TEST_PG_BIN for isolated PostgreSQL'; }
}
async function disposable(t) {
  const {Client} = require('pg');
  // No connection parameters or database URLs supplied by the host.
  const bin = process.env.TEST_PG_BIN || execFileSync('pg_config',['--bindir'],{encoding:'utf8'}).trim();
  const socket = fs.mkdtempSync(join(tmpdir(),'sbuild-history-'));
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
  async function connect(database='sbuild_history_test'){
    const c = new Client({host:socket,port:5432,user:'postgres',database,ssl:false});
    await c.connect();
    clients.add(c);
    return c;
  }
  const admin = await connect('postgres');
  await admin.query('create database sbuild_history_test');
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
    'tests/sql/estimate-import-jsonb-contract-baseline','supabase/staged/estimate_import_version_approval',
    'supabase/staged/estimate_import_room_provenance','supabase/staged/estimate_measurements');
  await db.query(`
    insert into public.sbuild_profiles values ('${owner}','Owner','owner',true),('${worker}','Member','worker',true);
    insert into public.sbuild_projects values ('${project}');
    insert into public.sbuild_project_members values ('${project}','${worker}');
  `);
  const session = async actor=>{
    const c = await connect();
    await c.query('set role authenticated');
    await c.query("select set_config('request.jwt.claim.sub',$1,false)",[actor]);
    return c;
  };
  t.diagnostic((await db.query('show server_version')).rows[0].server_version+' · private Unix socket');
  return {db,session};
}

function mark(number,version,row,quantity=5) {
  const review = {label:'Line '+number,kind:'work',quantity,unit:'м.п.'};
  return {...review,page:1,measurement:{
    schema:1,verified:true,review,id:'M1.'+number,page:1,pdfSha256,unit:review.unit,
    points:[[40,number*20],[140,number*20]],depthMetres:null,
    scale:{points:[[40,200],[140,200]],metres:5},
    binding:{projectId:project,importId:draft,version,row}
  }};
}

test('measured history survives legacy saves, concurrent revisions and delayed retry', {skip,timeout:60000},async t=>{
  const {db,session}=await disposable(t);
  const a=await session(owner), b=await session(owner), member=await session(worker);
  const call = async (c,sql,args=[]) => (await c.query('select public.'+sql+' as result',[project,draft,...args])).rows[0].result;
  const save=(c,op,version,rows)=>call(c,'sbuild_save_estimate_import($1,$2,$3,$4,$5,$6)',[id(op),version,'History',JSON.stringify(rows)]);
  const read=(c,v)=>call(c,'sbuild_get_estimate_import($1,$2,$3)',[v]);
  const history=c=>call(c,'sbuild_list_estimate_import_versions($1,$2)');
  const plain={label:'Text',kind:'work',quantity:1,unit:'м'};
  await save(a,10,0,[plain]);
  const second=[plain,mark(1,2,2),mark(2,2,3)];
  const saved=await save(a,11,1,second);
  const stripped=second.map(({measurement,...fields})=>fields);
  for(const lost of [stripped,[plain,mark(1,3,2)], [plain,mark(1,3,2),mark(3,3,3)]]) {
    await assert.rejects(save(b,12,2,lost),{code:'40001'});
  }
  const edited=[mark(2,3,1,4),plain,mark(1,3,3)];
  const changed=structuredClone(edited);
  changed[0].measurement.scale.metres=9;
  await assert.rejects(save(b,12,2,changed),{code:'40001'});
  assert.deepEqual((await history(a)).map(v=>v.version),[2,1]);
  t.diagnostic('Unsupported client, partial loss, mark substitution and scale overwrite rejected without new history.');

  const settled=await Promise.allSettled([save(a,13,2,edited),save(b,14,2,edited)]);
  assert.equal(settled.filter(x=>x.status==='fulfilled').length,1);
  assert.equal(settled.find(x=>x.status==='rejected').reason.code,'40001');
  const fresh=await session(owner);
  assert.deepEqual(await save(fresh,11,1,second),saved);
  await assert.rejects(save(fresh,11,1,stripped),{code:'22023'});
  assert.deepEqual((await history(fresh)).map(v=>v.version),[3,2,1]);
  for(const [index,expected] of [[plain],second,edited].entries()) {
    assert.deepEqual((await read(fresh,index+1)).rows,expected);
  }
  await assert.rejects(history(member),{code:'42501'});
  await assert.rejects(read(member,2),{code:'42501'});
  await assert.rejects(save(member,15,3,stripped),{code:'42501'});
  await db.query('update public.sbuild_profiles set active=false where user_id=$1',[owner]);
  await assert.rejects(save(fresh,11,1,second),{code:'42501'});
  await assert.rejects(history(fresh),{code:'42501'});
  t.diagnostic('One concurrent writer, one conflict, exact prior retry, intact revisions and access revocation.');
});

test('a local mark can gain its registered PDF once without losing history',{skip},async t=>{
  const {db,session}=await disposable(t);
  const c=await session(owner);
  await db.query(`insert into public.sbuild_project_pdfs(id,project_id,storage_path,title,uploaded_by,file_size)
    values ($1,$2,'p1','Plan',$3,100),($4,$2,'p2','Other',$3,100)`,[id(20),project,owner,id(21)]);
  const save=(version,pdfId)=>{
    const row=mark(1,version,1);
    if(pdfId) row.measurement.document={projectId:project,pdfId,roomId:null};
    return c.query('select public.sbuild_save_estimate_import($1,$2,$3,$4,$5,$6)',[project,draft,id(30+version),version-1,'Plan',JSON.stringify([row])]);
  };
  await save(1);
  await save(2,id(20));
  await assert.rejects(save(3,id(21)),{code:'40001'});
  await assert.rejects(save(3),{code:'40001'});
});
