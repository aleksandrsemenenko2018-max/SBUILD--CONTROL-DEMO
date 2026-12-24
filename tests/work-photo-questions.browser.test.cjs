const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

const fixture = `<!doctype html><meta charset="utf-8"><div><img id="photo" width="160" height="100" alt="Фото"></div><section id="panel"></section>
<script type="module">
import {mountWorkPhotoQuestions} from '/modules/work-photo-questions.js';
let scope={actor:'worker',role:'worker',photoId:'photo-a'};
window.calls=[];
const rows=[{id:'outside',photo_id:'outside',note:'Foreign note',x:0,y:0}];
const sb={from(){let photo;return {select(){return this;},eq(_,value){photo=value;return this;},order(){return this;},
 async limit(){return {data:rows.filter(row=>row.photo_id===photo || row.photo_id==='outside')};}};},
 async rpc(name,body){window.calls.push({name,body});
 if(!rows.some(row=>row.id===body.p_question_id))rows.push({
 id:body.p_question_id,photo_id:body.p_photo_id,note:body.p_note,x:body.p_x,y:body.p_y,width:body.p_width,height:body.p_height,
 });
 return window.calls.length===1?{error:{status:503}}:{data:body.p_question_id};
 }};
const app=mountWorkPhotoQuestions({sb,panel:document.querySelector('#panel'),image:document.querySelector('#photo'),getScope:()=>scope});
window.switchScope=async (photoId,role)=>{scope={actor:'worker',role,photoId};await app.refresh();};
await app.refresh();
</script>`;

test('private photo annotations validate bounds, retain retry IDs, and never appear for customers', async () => {
  const browser = await launchBrowser();
  const flow = await openPage(browser, () => undefined);
  try {
    const { page } = flow;
    await page.route(siteOrigin + '/work-photo-questions-test.html', route => route.fulfill({
      contentType:'text/html; charset=utf-8',body:fixture,
    }));
    await page.goto(siteOrigin + '/work-photo-questions-test.html');
    const save = page.getByRole('button',{name:'Додати питання'});
    await page.getByText('Питань до цього фото ще немає.').waitFor();
    await page.getByLabel('Позначка').selectOption('rectangle');
    for (const [label,value] of [['X','0.8'],['Y','0.25'],['Ширина','0.3'],['Висота','0.25']]) {
      await page.getByLabel(label,{exact:true}).fill(value);
    }
    await page.getByLabel('Питання',{exact:true}).fill('Перевірити примикання');
    await save.click();
    await page.getByText(/Вкажіть позначку в межах фото/).waitFor();
    assert.deepEqual(await page.evaluate(() => window.calls),[]);
    await page.getByLabel('X',{exact:true}).fill('0.2');
    await save.click();
    await page.getByText(/Не вдалося підтвердити питання/).waitFor();
    await save.click();
    await page.getByText('Питання збережено.').waitFor();
    assert.deepEqual(await page.evaluate(() => window.calls[0]),await page.evaluate(() => window.calls[1]));
    const call = await page.evaluate(() => window.calls[0]);
    assert.equal(call.body.p_photo_id,'photo-a');
    assert.equal(call.body.p_width,0.3);
    assert.equal(await page.getByRole('listitem').count(),1);
    await page.evaluate(() => window.switchScope('photo-b','worker'));
    assert.equal(await page.getByRole('listitem').count(),0);
    await page.evaluate(() => window.switchScope('photo-a','customer'));
    assert.equal(await save.isVisible(),false);
    assert.equal(await page.getByText('Перевірити примикання').count(),0);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('acknowledging a photo question preserves the next typed note and marker',async()=>{
 const browser=await launchBrowser();
 const flow=await openPage(browser,()=>undefined);
 try{
   const {page}=flow;
   const delayed=fixture.replace(
     "return window.calls.length===1?{error:{status:503}}:{data:body.p_question_id};",
     "return new Promise(resolve=>{window.releasePhotoQuestion=()=>resolve({data:body.p_question_id});});");
   const url=siteOrigin+'/work-photo-questions-delayed.html';
   await page.route(url,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:delayed}));
   await page.goto(url);
   await page.getByText('Питань до цього фото ще немає.').waitFor();
   const x=page.getByLabel('X',{exact:true}),y=page.getByLabel('Y',{exact:true});
   const note=page.getByLabel('Питання',{exact:true});
   await x.fill('0.2');await y.fill('0.25');
   await note.fill('Перше питання');
   await page.getByRole('button',{name:'Додати питання'}).click();
   await page.waitForFunction(()=>typeof window.releasePhotoQuestion==='function');
   await x.fill('0.35');await note.fill('Наступне питання ще не відправлено');
   await page.evaluate(()=>window.releasePhotoQuestion());
   await page.getByText('Питання збережено.',{exact:true}).waitFor();
   assert.equal(await page.getByRole('listitem').getByText('Перше питання',{exact:true}).count(),1);
   assert.equal(await note.inputValue(),'Наступне питання ще не відправлено');
   assert.equal(await x.inputValue(),'0.35');
   const calls=await page.evaluate(()=>window.calls);
   assert.equal(calls.length,1);
   assert.equal(calls[0].body.p_x,0.2);
   assert.equal(calls[0].body.p_note,'Перше питання');
   flow.assertClean();
 }finally{await flow.context.close();await browser.close();}
});

test('a confirmed photo question does not mask a failed reload of the question list',async()=>{
 const browser=await launchBrowser();
 const flow=await openPage(browser,()=>undefined);
 try{
   const {page}=flow;
   const variant=fixture
     .replace("async limit(){return {data:rows", "async limit(){if(window.calls.length&&!window.restoreQuestions)return {error:{status:503}};return {data:rows")
     .replace("return window.calls.length===1?{error:{status:503}}:{data:body.p_question_id};","return {data:body.p_question_id};");
   assert.notEqual(variant,fixture);
   const url=siteOrigin+'/work-photo-questions-readback.html';
   await page.route(url,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:variant}));
   await page.goto(url);
   await page.getByText('Питань до цього фото ще немає.').waitFor();
   await page.getByLabel('X',{exact:true}).fill('0.2');
   await page.getByLabel('Y',{exact:true}).fill('0.25');
   await page.getByLabel('Питання',{exact:true}).fill('Перевірити край');
   await page.getByRole('button',{name:'Додати питання'}).click();
   await page.getByText('Питання збережено, але список не вдалося оновити.',{exact:true}).waitFor({timeout:2000});
   assert.equal(await page.getByLabel('Питання',{exact:true}).inputValue(),'');
   assert.equal(await page.getByRole('listitem').count(),0);
   await page.evaluate(async()=>{window.restoreQuestions=true;await window.switchScope('photo-a','worker');});
   assert.equal(await page.getByRole('listitem').getByText('Перевірити край',{exact:true}).count(),1);
   assert.equal(await page.evaluate(()=>window.calls.length),1);
   flow.assertClean();
 }finally{await flow.context.close();await browser.close();}
});
