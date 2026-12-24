const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {join}=require('node:path');
const {test}=require('node:test');
const {launchBrowser}=require('./browser-fixture.cjs');

test('an owner profile refresh keeps the open error journal, but loss of access clears it',async()=>{
  const js=await readFile(join(__dirname,'../modules/error-journal.js'),'utf8');
  const language=await readFile(join(__dirname,'../modules/app-language.js'),'utf8');
  const moduleUrl=source=>'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
  const url=moduleUrl(js.replace("'./app-language.js'",JSON.stringify(moduleUrl(language))));
  const browser=await launchBrowser();
  try {
    const page=await browser.newPage();
    await page.setContent('<details hidden><summary>QA journal</summary><p role="status"></p><ul></ul></details>');
    await page.evaluate(async url=>{
      const {mountErrorJournal}=await import(url);
      let actor='qa-owner';
      window.journalCalls=[];
      const db={async rpc(name,params,options){
        window.journalCalls.push({name,params,options});
        return {data:[{occurred_at:'2026-12-16T07:00:00Z',module:'projects',error_code:'list_unavailable'}]};
      }};
      const controller=mountErrorJournal({db,panel:document.querySelector('details'),getAdmin:()=>actor});
      window.syncJournal=value=>{actor=value;controller.sync();};
      window.syncJournal(actor);
    },url);
    await page.getByText('QA journal').click();
    const item=page.getByRole('listitem');
    const expected='2026-12-16T07:00:00Z · projects · list_unavailable';
    assert.equal(await item.textContent(),expected);
    await page.evaluate(()=>window.syncJournal('qa-owner'));
    assert.equal(await item.count(),1);
    assert.equal(await item.textContent(),expected);
    assert.deepEqual(await page.evaluate(()=>window.journalCalls),[
      {name:'sbuild_recent_error_journal',params:{},options:{get:true}},
    ]);
    await page.evaluate(()=>window.syncJournal(null));
    assert.equal(await page.locator('details').isVisible(),false);
    assert.equal(await page.locator('li').count(),0);
  } finally { await browser.close(); }
});
