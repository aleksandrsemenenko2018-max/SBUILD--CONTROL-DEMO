const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {createServer,request:httpsRequest}=require('node:https');
const {mkdtemp,readFile,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {test}=require('node:test');
const {launchBrowser}=require('./browser-fixture.cjs');

test('pinned private acceptance preflight pairs bytes, schema and synthetic roles on a disposable HTTPS origin',async()=>{
 const root=await mkdtemp(join(tmpdir(),'sbuild-preflight-'));
 let server,browser;
 try{
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=127.0.0.1',
   '-addext','subjectAltName=IP:127.0.0.1','-keyout',join(root,'key.pem'),'-out',join(root,'cert.pem')],{stdio:'ignore'});
  const [key,cert]=await Promise.all([readFile(join(root,'key.pem')),readFile(join(root,'cert.pem'))]);
  const {preflightPrivateAcceptance}=await import('../scripts/private-acceptance-preflight.mjs');
  const {gateRoots,planStagingGates}=await import('../scripts/staging-gate-plan.mjs');
  const plan=JSON.parse(await readFile(join(__dirname,'../supabase/staging-plan.json'),'utf8'));
  const checklist=planStagingGates(plan,Object.keys(gateRoots),{}).checklist;
  const observations=Object.fromEntries(checklist.map(({file})=>[file,'verified']));
  const preview='https://private-preview.example.invalid',auth='https://abcdefghijklmnopqrst.supabase.co';
  const publishableKey='sb_publishable_synthetic_fixture_only';
  const gitSha='1234567890abcdef1234567890abcdef12345678';
  const fixtures=['owner','worker','client'].map((role,i)=>({
   role,userId:'00000000-0000-4000-8000-00000007900'+i,email:role+'@example.invalid',
   password:'disposable-auth-value',localizedRoleLabel:role,
  }));
  const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
  const app=`<!doctype html><html><head><meta charset="utf-8"></head><body>
   <form id="login"><label>Account<input id="email"></label><label>Test access<input type="password" id="password"></label>
    <button type="submit">Sign in</button></form>
   <div id="workspace" hidden><div id="identity"></div></div>
   <section id="ownerDashboardContents" hidden>Owner</section><section id="sbuildCustomerCabinet" hidden>Client</section>
   <script>
   const auth=${JSON.stringify(auth)}, key=${JSON.stringify(publishableKey)};
   document.getElementById('login').onsubmit=async event=>{
    event.preventDefault();
    fetch('https://github.com/should-not-be-contacted').catch(()=>{});
    fetch(auth+'/functions/v1/notification',{method:'POST',body:'no'}).catch(()=>{});
    fetch(auth+'/functions/v1/notification').catch(()=>{});
    const response=await fetch(auth+'/auth/v1/token?grant_type=password',{
      method:'POST',headers:{'Content-Type':'application/json',apikey:key},
      body:JSON.stringify({email:document.getElementById('email').value,password:document.getElementById('password').value})
    });
    const data=await response.json();
    const profile=await fetch(auth+'/rest/v1/fixture_role',{headers:{authorization:'Bearer '+data.access_token}});
    const {role,displayName}=await profile.json();
    document.getElementById('workspace').hidden=role==='client';
    document.getElementById('identity').dataset.profileRole=role;
    document.getElementById('identity').textContent=displayName||role;
    document.getElementById('ownerDashboardContents').hidden=role!=='owner';
    document.getElementById('sbuildCustomerCabinet').hidden=role!=='client';
   };
   </script></body></html>`;
  const files=new Map(Object.entries({
   '/app.html':app,
   '/sbuild-config.json':JSON.stringify({supabase_project:new URL(auth).hostname.split('.')[0]}),
   '/service-worker.js':'/* synthetic artifact */',
   '/manifest.webmanifest':'{}',
   '/modules/new.js':'/* exact module bytes */'
  }));
  const manifestBytes=Buffer.from(JSON.stringify({version:1,sourceSha:gitSha,files:[...files].map(([url,bytes])=>({
   path:url.slice(1),bytes:Buffer.byteLength(bytes),sha256:hash(bytes),
  }))}));
  files.set('/sbuild-build-manifest.json',manifestBytes);
  const config={preview:preview+'/app.html',authOrigin:auth,publishableKey,gitSha,
   expectedManifestSha256:hash(manifestBytes),expectedAppSha256:hash(app),syntheticOnly:true,fixtures,
   schemaEvidence:{gitSha,authOrigin:auth,observedAt:"2026-11-23T10:00:00Z",observations}};
  const seen=[],blocked=[],wrongBody='/* modified asset */';
  let corrupt=false,redirectToken=false,wrongWorkerRole=false;
  const jwt=(fixture)=>'eyJhbGciOiJIUzI1NiJ9.'+Buffer.from(JSON.stringify({sub:fixture.userId})).toString('base64url')+'.synthetic';
  server=createServer({key,cert},async(req,res)=>{
   const virtual=req.headers['x-synthetic-origin'];
   const {pathname,searchParams}=new URL(req.url,'https://127.0.0.1');
   seen.push({virtual,pathname,method:req.method});
   if(virtual===preview&&req.method==='GET'&&files.has(pathname)){
    res.setHeader('Content-Type',pathname.endsWith('.html')?'text/html':pathname.endsWith('.js')?'text/javascript':'application/json');
    res.end(corrupt&&pathname==='/modules/new.js'?wrongBody:files.get(pathname));
    return;
   }
   if(virtual!==auth){res.writeHead(404);res.end();return;}
   res.setHeader('Access-Control-Allow-Origin',preview);
   res.setHeader('Content-Type','application/json');
   if(pathname==='/auth/v1/health'){res.end(JSON.stringify({version:'synthetic'}));return;}
   if(pathname==='/auth/v1/token'&&req.method==='POST'&&searchParams.get('grant_type')==='password'){
    if(redirectToken){res.writeHead(307,{Location:auth+'/unexpected-redirect'});res.end();return;}
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    const data=JSON.parse(Buffer.concat(chunks).toString());
    const fixture=fixtures.find(item=>item.email===data.email&&item.password===data.password);
    assert.ok(fixture);
    res.end(JSON.stringify({access_token:jwt(fixture),user:{id:fixture.userId}}));return;
   }
   if(pathname==='/rest/v1/fixture_role'){
    const fixture=fixtures.find(item=>'Bearer '+jwt(item)===req.headers.authorization);
    assert.ok(fixture);
    res.end(JSON.stringify(wrongWorkerRole&&fixture.role==='worker'
     ?{role:'foreman',displayName:'worker'}:{role:fixture.role}));return;
   }
   res.writeHead(418);res.end();
  });
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  const local='https://127.0.0.1:'+server.address().port;
  const registered=url=>{
   const value=new URL(url);
   assert.ok([preview,auth].includes(value.origin),'No request may leave the disposable fixture');
   return {target:local+value.pathname+value.search,origin:value.origin};
  };
  const request=(url,{method='GET',headers={},redirect,signal}={})=>new Promise((resolve,reject)=>{
   const {target,origin}=registered(url);assert.equal(redirect,'error');
   const wire=httpsRequest(target,{method,headers:{...headers,'x-synthetic-origin':origin},ca:cert,signal},res=>{
    const chunks=[];res.on('data',x=>chunks.push(x));res.on('error',reject);res.on('end',()=>{
     if(res.statusCode>=300&&res.statusCode<400){reject(Error('redirect'));return;}
     resolve(new Response(Buffer.concat(chunks),{status:res.statusCode,headers:res.headers}));
    });
   });
   wire.on('error',reject);wire.end();
  });
  browser=await launchBrowser();
  const adapter={async newContext(opts){
   const context=await browser.newContext(opts);
   return {
    routeWebSocket:(...x)=>context.routeWebSocket(...x),
    addInitScript:(...x)=>context.addInitScript(...x),
    newPage:()=>context.newPage(),close:()=>context.close(),
    route:(pattern,handler)=>context.route(pattern,async route=>{
     const native=route.request();
     return handler({
      request:()=>native,
      abort:()=>{blocked.push(new URL(native.url()).pathname);return route.abort();},
      fulfill:options=>route.fulfill(options),
      fetch:({timeout,maxRedirects})=>{
       assert.equal(maxRedirects,0);
       const {target,origin}=registered(native.url());
       assert.equal(new URL(target).origin,local);
       return context.request.fetch(target,{
        method:native.method(),headers:{...native.headers(),'x-synthetic-origin':origin},data:native.postDataBuffer()??undefined,
        timeout,maxRedirects,ignoreHTTPSErrors:true,
       });
      },
     });
    }),
   };
  }};
  const base={manifestBytes,stagingPlan:plan,request,browser:adapter,runSyntheticRoles:true};
  const firstRequirement=Object.keys(observations)[0];
  const pending=await preflightPrivateAcceptance({...config,schemaEvidence:{...config.schemaEvidence,
   observations:{...observations,[firstRequirement]:'present-unverified'}}},base);
  assert.equal(pending.code,'SCHEMA_NOT_VERIFIED');
  for (const mismatch of [{gitSha:'2'.repeat(40)},{authOrigin:'https://zyxwvutsrqponmlkjihg.supabase.co'}]) {
   const stale=await preflightPrivateAcceptance({...config,schemaEvidence:{...config.schemaEvidence,...mismatch}},base);
   assert.equal(stale.code,'SCHEMA_EVIDENCE_NOT_BOUND');
  }
  assert.deepEqual(seen,[]);
  const production=JSON.parse(await readFile(join(__dirname,'../sbuild-config.json'),'utf8')).supabase_project;
  const badProduction=await preflightPrivateAcceptance({...config,authOrigin:'https://'+production+'.supabase.co'},base);
  assert.equal(badProduction.code,'INVALID_PINS_OR_INPUT');
  assert.deepEqual(seen,[]);
  const originalModule=files.get('/modules/new.js');
  const unsafeModule='/* https://'+production+'.supabase.co */';
  const unsafe=JSON.parse(manifestBytes);
  Object.assign(unsafe.files.find(file=>file.path==='modules/new.js'),{
   bytes:Buffer.byteLength(unsafeModule),sha256:hash(unsafeModule),
  });
  const unsafeManifest=Buffer.from(JSON.stringify(unsafe));
  files.set('/modules/new.js',unsafeModule);
  files.set('/sbuild-build-manifest.json',unsafeManifest);
  const unsafePinned=await preflightPrivateAcceptance({...config,expectedManifestSha256:hash(unsafeManifest)},
   {...base,manifestBytes:unsafeManifest});
  assert.equal(unsafePinned.code,'ARTIFACT_NOT_MATCHED');
  assert.ok(!seen.some(row=>row.pathname.startsWith('/auth/')));
  files.set('/modules/new.js',originalModule);
  files.set('/sbuild-build-manifest.json',manifestBytes);
  corrupt=true;
  const wrong=await preflightPrivateAcceptance(config,base);
  assert.equal(wrong.code,'ARTIFACT_NOT_MATCHED');
  assert.ok(!seen.some(row=>row.pathname.startsWith('/auth/')),'no token or health check on wrong bytes');
  corrupt=false;
  const readonly=await preflightPrivateAcceptance(config,{...base,runSyntheticRoles:false});
  assert.equal(readonly.code,'SYNTHETIC_ROLES_NOT_RUN');
  assert.equal(seen.filter(row=>row.method==='POST').length,0);
  const result=await preflightPrivateAcceptance(config,base);
  assert.deepEqual(result.roles,fixtures.map(({role})=>({role,ok:true})));
  assert.equal(result.verifiedFiles,5);
  assert.equal(result.ready,true);
  assert.equal(result.acceptanceGranted,false);
  assert.equal(result.productionApproved,false);
  assert.equal(seen.filter(row=>row.method==='POST').length,3);
  assert.ok(!seen.some(row=>row.pathname.includes('notification')||row.pathname.includes('should-not')));
  assert.ok(blocked.includes('/functions/v1/notification')&&blocked.includes('/should-not-be-contacted'));
  wrongWorkerRole=true;
  const collision=await preflightPrivateAcceptance(config,base);
  assert.equal(collision.code,'SYNTHETIC_ROLES_NOT_VERIFIED');
  assert.deepEqual(collision.roles,[{role:'owner',ok:true},{role:'worker',ok:false}]);
  wrongWorkerRole=false;
  redirectToken=true;
  const failed=await preflightPrivateAcceptance(config,base);
  assert.equal(failed.code,'SYNTHETIC_ROLES_NOT_VERIFIED');
  assert.deepEqual(failed.roles,[{role:'owner',ok:false}]);
  assert.equal(seen.filter(row=>row.method==='POST').length,6);
  assert.ok(!seen.some(row=>row.pathname==='/unexpected-redirect'));
 }finally{
  await browser?.close();
  if(server)await new Promise(resolve=>server.close(resolve));
  await rm(root,{recursive:true,force:true});
 }
});
