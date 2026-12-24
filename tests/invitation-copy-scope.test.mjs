import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { translateAppText } from '../modules/app-language.js';

async function verifyCopyFollowsActiveInvite(app,assert){
  const start=app.indexOf('$("copyInvite").onclick=');
  const end=app.indexOf('$("sendTelegram").onclick=',start);
  assert.ok(start>=0&&end>start);
  let resolve,writeCount=0;
  const pending=new Promise(done=>{resolve=done;});
  const notices=[], copied=[];
  const nodes={copyInvite:{},inviteLink:{value:'confirmed-fixture-A'},status:{}};
  const i18n={setText(node,key,params){node.textContent=translateAppText('uk',key,params);notices.push(node.textContent);}};
  const navigator={clipboard:{writeText(value){
    copied.push(value);
    return ++writeCount===1?pending:Promise.resolve();
  }}};
  const change=new Function('$','navigator','status','i18n',`
    let inviteCreateSequence=0;
    ${app.slice(start,end)}
    return value=>{inviteCreateSequence++;$('inviteLink').value=value;};
  `)(id=>nodes[id],navigator,message=>notices.push(message),i18n);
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
