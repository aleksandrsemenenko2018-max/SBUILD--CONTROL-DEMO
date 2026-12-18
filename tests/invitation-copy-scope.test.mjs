import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

async function verifyCopyFollowsActiveInvite(app,assert){
  const start=app.indexOf('$("copyInvite").onclick=');
  const end=app.indexOf('$("sendTelegram").onclick=',start);
  assert.ok(start>=0&&end>start);
  let resolve,writeCount=0;
  const pending=new Promise(done=>{resolve=done;});
  const notices=[], copied=[];
  const nodes={copyInvite:{},inviteLink:{value:'confirmed-fixture-A'}};
  const navigator={clipboard:{writeText(value){
    copied.push(value);
    return ++writeCount===1?pending:Promise.resolve();
  }}};
  const change=new Function('$','navigator','status',`
    let inviteCreateSequence=0;
    ${app.slice(start,end)}
    return value=>{inviteCreateSequence++;$('inviteLink').value=value;};
  `)(id=>nodes[id],navigator,message=>notices.push(message));
  const first=nodes.copyInvite.onclick();
  change('confirmed-fixture-B');
  resolve();
  await first;
  assert.deepEqual(notices,[]);
  await nodes.copyInvite.onclick();
  assert.deepEqual(copied,['confirmed-fixture-A','confirmed-fixture-B']);
  assert.deepEqual(notices,['Посилання скопійовано']);
}

test('copy of a replaced invitation does not set the current invitation status',async()=>{
 await verifyCopyFollowsActiveInvite(readFileSync(new URL('../app.html',import.meta.url),'utf8'),assert);
});
