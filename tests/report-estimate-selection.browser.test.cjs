const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {join}=require('node:path');
const {test}=require('node:test');
const {launchBrowser}=require('./browser-fixture.cjs');
test('reloading the same zone cannot silently turn a linked measurement into one without an estimate',async()=>{
 const file=name=>readFile(join(__dirname,'../modules',name+'.js'),'utf8');
 const pack=source=>'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
 const catalog=pack((await file('work-catalog')).replace('./quality-templates.js',pack(await file('quality-templates'))));
 const url=pack((await file('report-estimate-link')).replace('./work-catalog.js',catalog)
   .replace('./app-language.js',pack(await file('app-language')))
   .replace('./estimate-fixed-worker-rate.js',pack((await file('estimate-fixed-worker-rate')).replace('./app-language.js',pack(await file('app-language'))))));
 const browser=await launchBrowser();
 try {
  const page=await browser.newPage();
  await page.setContent('<main><button data-load-estimate-items>Показати</button><div data-estimate-item-field hidden><select data-estimate-item></select></div><p data-estimate-item-status></p></main>');
  await page.evaluate(async url=>{
   const {mountReportEstimateLink}=await import(url);
   const item={id:'line-1',description:'Штукатурка',unit:'м²',catalog_id:'cat-1'};
   window.loads=0;
   const db={rpc(){const attempt=++window.loads;return attempt===2?
    new Promise(resolve=>window.fail=()=>resolve({error:new Error('network')})):
    Promise.resolve({data:attempt===4?[]:[item]});}};
   const link=mountReportEstimateLink(db,document.querySelector('main'),()=>({actor:'a',project:'p',zone:'z',role:'worker'}));
   window.value=()=>{try{return link.dataFor(['м²']);}catch{return 'blocked';}};
  },url);
  const load=page.getByRole('button',{name:'Показати'}), select=page.locator('[data-estimate-item]');
  const state=()=>page.evaluate(()=>window.value());
  await load.click();
  await select.selectOption('line-1');
  assert.deepEqual(await state(),{estimate_item_id:'line-1',catalog_id:'cat-1'});
  await load.click();
  await page.waitForFunction(()=>typeof window.fail==='function');
  assert.equal(await state(),'blocked');
  await page.evaluate(()=>window.fail());
  await load.isEnabled().then(async()=>page.waitForFunction(()=>!document.querySelector('[data-load-estimate-items]').disabled));
  assert.equal(await state(),'blocked');
  await load.click();
  assert.deepEqual(await state(),{estimate_item_id:'line-1',catalog_id:'cat-1'});
  await load.click();
  assert.equal(await state(),'blocked');
  await select.selectOption('');
  assert.deepEqual(await state(),{});
 } finally{await browser.close();}
});
