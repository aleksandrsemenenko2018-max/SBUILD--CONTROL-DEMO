const assert=require('node:assert/strict');
const { createHash }=require('node:crypto');
const { mkdtemp, readFile, rm }=require('node:fs/promises');
const { tmpdir }=require('node:os');
const { join }=require('node:path');
const { test }=require('node:test');
const { launchBrowser, openPage, siteOrigin }=require('./browser-fixture.cjs');

test('private PDF page canvas works with the renderer CDN blocked',async()=>{
 const browser=await launchBrowser();
 const flow=await openPage(browser,()=>{throw Error('No live database requests expected');});
 const dir=await mkdtemp(join(tmpdir(),'sbuild-pdf-private-'));
 try{
  const {page,context}=flow;
  const out=join(dir,'build');
  const {buildStagingPreview}=await import('../scripts/build-staging-preview.mjs');
  await buildStagingPreview(out,'https://abcdefghijklmnopqrst.supabase.co','sb_publishable_synthetic_pdf_123456');
  const requests=[];
  await context.route(siteOrigin+'/release/**', async route=>{
   const path=new URL(route.request().url()).pathname.slice('/release/'.length);
   requests.push(path);
   if(path==='fixture.html') return route.fulfill({contentType:'text/html; charset=utf-8',body:
    '<!doctype html><input type="file" id="pdf"><input type="number" id="page" value="1"><button id="open">Open</button><p id="status" role="status"></p><div id="output"></div>'});
   if(!/^modules\/[\w-]+\.js$/.test(path))return route.abort();
   const contents=await readFile(join(out,path)).catch(()=>null);
   return route.fulfill(contents?{contentType:'text/javascript',body:contents}:{status:404});
  });
  const blocked=[];
  await context.route('https://esm.sh/**', route=>{blocked.push(route.request().url());return route.abort();});
  await page.goto(siteOrigin+'/release/fixture.html');
  await page.evaluate(async()=>{
   const {bindPdfPagePreview}=await import('/release/modules/pdf-page-preview.js');
   const $=id=>document.getElementById(id);
   bindPdfPagePreview({input:$('pdf'),number:$('page'),button:$('open'),output:$('output'),status:$('status'),
    onPageRendered({page,pageCount}) {window.rendered={page,pageCount};}});
  });
  await page.locator('#pdf').setInputFiles(join(__dirname,'fixtures','estimate-mixed-en.pdf'));
  await page.getByRole('button',{name:'Open'}).click();
  await page.waitForFunction(()=>typeof window.rendered==='object'||document.querySelector('#status').textContent.includes('Failed'),null,{timeout:8000});
  assert.match(await page.getByRole('status').textContent(),/Сторінка 1 з /);
  assert.equal(await page.locator('canvas').count(),1);
  assert.equal(await page.evaluate(()=>window.rendered.page),1);
  assert.deepEqual(blocked,[]);
  const manifest=JSON.parse(await readFile(join(out,'sbuild-build-manifest.json'),'utf8'));
  for(const path of ['modules/vendor-pdfjs.js','modules/vendor-pdfjs-worker.js']){
   const bytes=await readFile(join(out,path));
   assert.ok(requests.includes(path));
   assert.deepEqual(manifest.files.find(row=>row.path===path),
    {path,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});
  }
  flow.assertClean();
 }finally{
  await flow.context.close();
  await browser.close();
  await rm(dir,{recursive:true,force:true});
 }
});
