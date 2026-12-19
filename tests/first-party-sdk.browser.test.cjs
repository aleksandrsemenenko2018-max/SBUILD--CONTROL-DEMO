const assert = require('node:assert/strict');
const {createHash}=require('node:crypto');
const {mkdtemp,readFile,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {extname,join}=require('node:path');
const {test}=require('node:test');
const {launchBrowser,siteOrigin}=require('./browser-fixture.cjs');

test('a built private candidate starts sign-in with the SDK CDN unavailable', async () => {
  const tmp=await mkdtemp(join(tmpdir(),'sbuild-local-sdk-'));
  const browser=await launchBrowser();
  try {
    const output=join(tmp,'preview');
    const {buildStagingPreview}=await import('../scripts/build-staging-preview.mjs');
    await buildStagingPreview(output,'https://abcdefghijklmnopqrst.supabase.co/','sb_publishable_ThisIsOnlyAFakeFixtureKey');
    const manifest=JSON.parse(await readFile(join(output,'sbuild-build-manifest.json'),'utf8'));
    const asset='modules/vendor-supabase.js';
    const bytes=await readFile(join(output,asset));
    assert.deepEqual(manifest.files.find(file=>file.path===asset),{
      path:asset,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),
    });
    const embedded=bytes.subarray(bytes.indexOf('*/\n')+3,bytes.lastIndexOf('\nexport const createClient ='));
    assert.equal(createHash('sha256').update(embedded).digest('hex'),
      '8816af04d9915dbba1882d6f84f0b402dc40268063a63d9c66d24f52f371c263');
    for(const filename of ['app.html','index.html','director.html','premium-dashboard.html']){
      const html=await readFile(join(output,filename),'utf8');
      assert.match(html,/import \{createClient\} from "\.\/modules\/vendor-supabase\.js"/);
      assert.doesNotMatch(html,/esm\.sh\/@supabase/);
    }
    const context=await browser.newContext({serviceWorkers:'block'});
    const page=await context.newPage();
    const errors=[];
    const loads=[];
    page.on('pageerror',error=>errors.push(error.message));
    await context.routeWebSocket('**/*',socket=>socket.close());
    await context.route('**/*',async route=>{
      const req=route.request();
      const {origin,pathname}=new URL(req.url());
      if(origin!==siteOrigin||req.method()!=='GET'|| !/^\/(?:app\.html|modules\/[\w.-]+\.js|sbuild-config\.json|manifest\.webmanifest|icons\/[\w.-]+)$/.test(pathname)){
        loads.push({origin,pathname,blocked:true});
        return route.abort('internetdisconnected');
      }
      const type={'.html':'text/html; charset=utf-8','.js':'application/javascript','.json':'application/json',
        '.webmanifest':'application/manifest+json','.png':'image/png'}[extname(pathname)];
      loads.push({origin,pathname,blocked:false});
      return route.fulfill({body:await readFile(join(output,pathname.slice(1))),contentType:type});
    });
    await page.goto(siteOrigin+'/app.html');
    await page.waitForFunction(()=>typeof document.querySelector('#login')?.onsubmit==='function');
    assert.ok(loads.some(item=>item.pathname==='/'+asset&&!item.blocked));
    assert.equal(loads.some(item=>item.origin==='https://esm.sh'),false);
    assert.deepEqual(errors,[]);
  } finally {
    await browser.close();
    await rm(tmp,{recursive:true,force:true});
  }
});
