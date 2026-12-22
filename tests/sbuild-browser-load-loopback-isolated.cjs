// Run outside the project checkout: node sbuild-browser-load-loopback.cjs <checkout> <loopback /app.html> <1..20>.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { performance } = require('node:perf_hooks');
const { createRequire } = require('node:module');
const { join, resolve } = require('node:path');

const sha = 'dd8caf801190d8b868f93794f36f1e10fa3abb72';
function config() {
  assert.equal(process.env.SBUILD_ALLOW_SYNTHETIC_BROWSER_LOAD,'isolated-loopback-only','explicit synthetic opt-in required');
  assert.equal(process.argv.length,5,'expected checkout, literal loopback /app.html and count');
  const [, , path, address, count] = process.argv;
  assert.match(address,/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}\/app\.html$/,'only literal HTTP loopback /app.html');
  const target = new URL(address);
  assert.equal(target.href,address);
  assert.match(count,/^(?:[1-9]|1[0-9]|20)$/,'bounded to at most 20 sessions');
  return {root:resolve(path), target, count:Number(count)};
}
const media = {html:'text/html;charset=utf-8',js:'text/javascript;charset=utf-8',mjs:'text/javascript;charset=utf-8',
  json:'application/json',webmanifest:'application/manifest+json',png:'image/png'};
const fixtureOrigin='https://sbuild-load-fixture.invalid';
const fixtureKey='sb_publishable_sbuild_local_fixture_inert_000000';
function makeRuntimeAssetGate(pinnedApp) {
  const originPattern=/^const sbuildStorageOrigin="(https:\/\/([a-z0-9]{20})\.supabase\.co)";$/gm;
  const keyPattern=/^const sb=createClient\(sbuildStorageOrigin,"(sb_publishable_[A-Za-z0-9_-]+)"\);$/gm;
  const origins=[...pinnedApp.matchAll(originPattern)], keys=[...pinnedApp.matchAll(keyPattern)];
  assert.equal(origins.length,1,'pinned source origin declaration must be unique');
  assert.equal(keys.length,1,'pinned source client declaration must be unique');
  const [, origin, ref]=origins[0], [, key]=keys[0];
  const occurrences = value => pinnedApp.split(value).length-1;
  // Pinned dd8caf8 uses both literals in the client declaration and two UI callbacks.
  assert.equal(occurrences(origin),3,'unexpected pinned provider origin literal count');
  assert.equal(occurrences(key),3,'unexpected pinned publishable key literal count');
  const safeBody = buffer => {
    const content=Buffer.isBuffer(buffer)?buffer:Buffer.from(buffer);
    assert.ok(!content.includes(ref)&&!content.includes(key),'refuse asset containing a pinned provider identity');
    return content;
  };
  // The single runtime-only adaptation, with two precise literal replacements.
  // All other app data and static modules come from the pinned Git object.
  const runtimeApp=safeBody(pinnedApp.replaceAll(origin,fixtureOrigin).replaceAll(key,fixtureKey));
  return {runtimeApp,safeBody};
}
async function run() {
  const {root,target,count}=config();
  const git = (args, options={}) => execFileSync('git',['-C',root,...args],{stdio:['ignore','pipe','ignore'],maxBuffer:16*1024*1024,...options});
  assert.equal(git(['rev-parse','HEAD'],{encoding:'utf8'}).trim(),sha,'PINNED_HEAD_MISMATCH');
  const assets=new Map();
  const exactAsset = name => {
    if (!assets.has(name)) assets.set(name,git(['show',sha+':'+name]));
    return assets.get(name);
  };
  const app = exactAsset('app.html').toString('utf8');
  const {runtimeApp,safeBody}=makeRuntimeAssetGate(app);
  const served = name => name==='app.html'?runtimeApp:safeBody(exactAsset(name));
  for (const [, path] of app.matchAll(/(?:\bfrom\s+|\bsrc=)["']\.\/(modules\/[\w.-]+\.(?:js|mjs))["']/g)) served(path);
  const localRequire = createRequire(join(root,'package.json'));
  const { chromium } = process.env.SBUILD_LOCAL_PLAYWRIGHT_MODULE
    ? require(resolve(process.env.SBUILD_LOCAL_PLAYWRIGHT_MODULE)) : localRequire('playwright');
  const browser = await chromium.launch({args:['--disable-background-networking','--disable-sync','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const began = performance.now();
  const states=[];
  let waitRelease;
  const released = new Promise(resolve=>{waitRelease=resolve;});
  const runs=[];
  try {
    for (let index=1; index<=count; index++) {
      const role=index%2?'owner':'worker';
      const id='00000000-0000-4000-8000-'+String(index).padStart(12,'0');
      const projectId='10000000-0000-4000-8000-'+String(index).padStart(12,'0');
      const name='Synthetic object '+index;
      const email='fixture-'+index+'@example.invalid', password='synthetic-only-'+index+'-never-transmit';
      const token='mock-load-token-'+index;
      const user={id,email,aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},
        created_at:'2026-12-20T00:00:00Z'};
      const context=await browser.newContext({serviceWorkers:'block'});
      const state={context,index,role,denials:0,auth:0,projectReads:0,pageErrors:0};
      states.push(state);
      await context.routeWebSocket('**/*',route=>route.close());
      await context.route('**/*',async route=>{
        const req=route.request(), url=new URL(req.url()), method=req.method(), path=url.pathname;
        const abort=()=>{ state.denials++; return route.abort(); };
        if (url.origin===target.origin && method==='GET' &&
             /^\/(?:app\.html|modules\/[\w.-]+\.(?:js|mjs)|manifest\.webmanifest|icons\/sbuild-(?:192|512)\.png)$/.test(path)) {
          const ext=path.split('.').at(-1);
          try { return await route.fulfill({contentType:media[ext],body:served(path.slice(1))}); }
          catch { return abort(); }
        }
        if ((url.hostname==='images.unsplash.com' && req.resourceType()==='image') ||
            (url.origin===target.origin && path==='/favicon.ico')) return route.abort(); // Decorative, never fetched.
        if (url.origin!==fixtureOrigin || path.startsWith('/functions/')) return abort();
        const cors={'access-control-allow-origin':target.origin,'access-control-allow-methods':'GET, POST, OPTIONS',
          'access-control-allow-headers':'authorization, apikey, content-type, x-client-info, accept-profile, content-profile, prefer'};
        if (method==='OPTIONS') return route.fulfill({status:204,headers:cors});
        const respond = json => route.fulfill({json,headers:cors});
        if (method==='POST' && path==='/auth/v1/token' && url.searchParams.get('grant_type')==='password') {
          let value;
          try { value=req.postDataJSON(); } catch { return abort(); }
          if (value?.email!==email || value?.password!==password) return abort();
          state.auth++;
          return respond({access_token:token,refresh_token:'mock-refresh-'+index,expires_in:3600,token_type:'bearer',user});
        }
        if (method!=='GET' || req.headers().authorization!=='Bearer '+token) return abort();
        switch(path) {
          case '/auth/v1/user': return respond(user);
          case '/rest/v1/sbuild_profiles': {
            const requested=url.searchParams.get('user_id');
            return respond(requested && requested!=='eq.'+id
              ? [] : [{user_id:id,full_name:'Synthetic '+role,active:true,role}]);
          }
          case '/rest/v1/sbuild_projects':
            state.projectReads++;
            return respond(url.searchParams.has('id') && url.searchParams.get('id')!=='eq.'+projectId
              ? [] : [{id:projectId,name,address:'Synthetic QA address',status:'active'}]);
          default:
            if (path.startsWith('/rest/v1/')) return respond([]);
            return abort();
        }
      });
      const page=await context.newPage();
      page.setDefaultTimeout(12000);
      page.on('pageerror',()=>state.pageErrors++);
      runs.push(async()=>{
        await released;
        const start=performance.now();
        try {
          await page.goto(target.href,{timeout:20000,waitUntil:'domcontentloaded'});
          await page.waitForFunction(()=>typeof document.querySelector('#login')?.onsubmit==='function');
          await page.locator('#email').fill(email);
          await page.locator('#password').fill(password);
          await page.locator('#login button[type=submit], #login button:not([type])').first().click();
          await page.locator('#identity[data-profile-role="'+role+'"]').waitFor({state:'attached'});
          await page.locator('[data-tab="projects"]:visible').first().click();
          const list=page.locator('#projectList');
          await list.getByText(name,{exact:true}).waitFor();
          assert.equal(await list.locator('article.sbuild-project-row').count(),1);
          assert.equal(state.auth,1);
          assert.ok(state.projectReads>=1);
          assert.equal(state.denials+state.pageErrors,0);
          return {session:index,role,result:'passed',ms:Math.round(performance.now()-start)};
        } catch (error) {
          return {session:index,role,result:'failed',reason:error.name,ms:Math.round(performance.now()-start),
            blocked:state.denials,pageErrors:state.pageErrors};
        }
      });
    }
    const pending=runs.map(action=>action());
    const windowStart=performance.now();
    waitRelease();
    const sessions=await Promise.all(pending);
    const accepted=sessions.filter(row=>row.result==='passed').map(row=>row.ms).sort((a,b)=>a-b);
    const p95=accepted.length===count?accepted[Math.ceil(0.95*accepted.length)-1]:null;
    console.log(JSON.stringify({evidence:'LOCAL-MOCK-BROWSER-APP-NOT-HOSTED',sha,planned:count,succeeded:accepted.length,
      failed:count-accepted.length,p95Ms:p95,concurrentWindowMs:Math.round(performance.now()-windowStart),setupMs:Math.round(windowStart-began),sessions},null,2));
    if (accepted.length!==count) process.exitCode=1;
  } finally {
    await Promise.allSettled(states.map(state=>state.context.close()));
    await browser.close();
  }
}
run().catch(error=>{console.error(error.message);process.exitCode=1;});
