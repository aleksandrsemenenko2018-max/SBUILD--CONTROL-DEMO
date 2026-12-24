import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { translateAppText } from '../modules/app-language.js';

async function verifyDesignerAttachmentFallback(app, assert) {
  const start=app.indexOf('async function sbuildQuestionMessage(');
  const end=app.indexOf('async function sbuildRenderQuestions(',start);
  assert.ok(start>=0&&end>start);
  const document={createElement(tag){return {tag,children:[],append(child){this.children.push(child);}};}};
  const failed='synthetic/missing.pdf', approved='synthetic/approved.png';
  const requests=[];
  let reopened=false;
  const signed='https://files.example.invalid/safe/approved.png';
  const db={storage:{from(bucket){
    assert.equal(bucket,'sbuild-question-media');
    return {async createSignedUrl(path, seconds) {
      requests.push([path,seconds]);
      if(path===failed)throw new Error('asset request interrupted');
      return reopened ? {data:{signedUrl:signed},error:Error('asset unavailable')} : {data:{signedUrl:signed}};
    }};
  }}};
  const render=new Function('document','sb','isStorageObjectPath','signedStorageUrl','sbuildStorageOrigin','i18n',`
    ${app.slice(start,end)}
return sbuildQuestionMessage;
  `)(document,db,p=>typeof p==='string',href=>href===signed?href:null,'https://files.example.invalid',
    {setText(node,key,params){node.textContent=translateAppText('uk',key,params);}});
  const renderAll=async()=>{
    const rows=[];
    for(const path of [failed,approved])rows.push(await render({media_path:path,body:path},'Telegram · '));
    return rows;
  };
  const views=await renderAll();
  assert.equal(views[0].children[0].textContent,' · Вкладення недоступне');
  assert.deepEqual(views.flatMap(row=>row.children.filter(c=>c.tag==='a').map(c=>c.href)),[signed]);
  reopened=true;
  const openedAgain=await renderAll();
  assert.equal(openedAgain.flatMap(row=>row.children.filter(c=>c.tag==='a')).length,0);
  assert.equal(openedAgain[1].children[0].textContent,' · Вкладення недоступне');
  assert.deepEqual(requests,[[failed,600],[approved,600],[failed,600],[approved,600]]);
}

test('one unavailable designer attachment leaves valid links and a new render discards an old link', async()=>{
  await verifyDesignerAttachmentFallback(readFileSync(new URL('../app.html', import.meta.url),'utf8'),assert);
});
