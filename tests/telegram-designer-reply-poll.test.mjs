import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

async function verifyReplyHistoryAcknowledgement(app,assert,firstBatchMalformed=false){
 const start=app.indexOf('let sbuildSeenReplies=');
 const end=app.indexOf('setInterval(()=>sbuildCheckTelegramReplies()',start);
 assert.ok(start>=0&&end>start);
 const messages=[], queries=[];
 let refreshes=0, records=[];
 const db={from(){return {select(){return this;},not(){return this;},order(){return this;},limit(){
   queries.push(records);
   return Promise.resolve({data:records});
  }};}};
 const poll=new Function('sb','status','sbuildLoadComms','user','document','window',
   app.slice(start,end)+'\nreturn sbuildCheckTelegramReplies;')(
   db,x=>messages.push(x),async()=>{refreshes++;},{id:'owner'},{hidden:false},{}
 );
 if(!firstBatchMalformed)await poll();
 records=[{body:'metadata without identity',created_at:'2026-12-17T12:00:00Z'}];
 await poll();
 assert.equal(messages.length,0);
 assert.equal(refreshes,0);
 const row={id:'00000000-0000-4000-8000-000000000001',
   question_id:'00000000-0000-4000-8000-000000000002',body:null};
 records=[{body:'malformed'},row,row];
 await poll();
 if(firstBatchMalformed){
   assert.equal(messages.length,0);
   assert.equal(refreshes,0);
   records=[row,{...row,id:'00000000-0000-4000-8000-000000000003'}];
   await poll();
 }
 assert.equal(messages.length,1);
 assert.match(messages[0],/Отримано 1 відповідь/u);
 assert.equal(refreshes,1);
 assert.equal(queries.length,3);
}

test('designer reply polling counts only distinct history rows with a confirmed identity',async()=>{
  const app=readFileSync(new URL('../app.html',import.meta.url),'utf8');
  await verifyReplyHistoryAcknowledgement(app,assert);
  await verifyReplyHistoryAcknowledgement(app,assert,true);
});
