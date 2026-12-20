import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

async function verifyLogoutClearsLoginForm(app,assert){
 const marker='$("logout").onclick=',start=app.indexOf(marker);
 const end=app.indexOf('const sectionTabs=',start);
 assert.ok(start>=0&&end>start);
 const nodes={logout:{},email:{value:'qa-only@example.invalid'},password:{value:'synthetic-only'},
   approvalList:{replaceChildren(){}}};
 const notices=[];
 let resolveLogout;
 const pending=new Promise(resolve=>{resolveLogout=resolve;});
 new Function('$','sb','refresh',`
   let authEpoch=0, approvalListRequest=0;
   ${app.slice(start,end)}
 `)(id=>nodes[id],{auth:{signOut:()=>pending}},async()=>{notices.push('refresh');});
 const result=nodes.logout.onclick();
 try{
   assert.equal(nodes.email.value,'');
   assert.equal(nodes.password.value,'');
   assert.equal(notices.length,0);
 }finally{
   resolveLogout();
   await result;
 }
 assert.equal(notices.length,1);
}

test('explicit logout clears the previous login form before the session response',async()=>{
 await verifyLogoutClearsLoginForm(readFileSync(new URL('../app.html',import.meta.url),'utf8'),assert);
});
