import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

async function verifyLoginDiagnostic(app,assert){
 const start=app.indexOf('$("login").onsubmit=');
 const end=app.indexOf('$("showSignup").onclick=',start);
 assert.ok(start>=0&&end>start);
 const nodes={login:{},email:{value:'synthetic@example.invalid'},password:{value:'placeholder'},status:{}};
 const events=[];
 let result={error:{message:'Synthetic upstream diagnostic field'}};
 let refreshes=0;
 const db={auth:{async signInWithPassword(){if(result instanceof Error)throw result;return result;}}};
 new Function('$','sb','refresh','err','i18n',app.slice(start,end))(
  id=>nodes[id],db,async()=>{refreshes++;},error=>events.push(error.message),{setText:(_node,key)=>events.push(key)}
 );
 const submit=()=>nodes.login.onsubmit({preventDefault(){}});
 await submit();
 assert.deepEqual(events,['auth.loginUnavailable']);
 result=new Error('Synthetic unavailable field');
 await submit();
 assert.equal(events.at(-1),'auth.loginUnavailable');
 result={error:{message:'Invalid login credentials'}};
 await submit();
 assert.equal(events.at(-1),'auth.invalidCredentials');
 result={error:null};
 await submit();
 assert.equal(refreshes,1);
 assert.equal(events.length,3);
}

test('login diagnostics use only controlled UI messages for rejected or unavailable responses',async()=>{
 await verifyLoginDiagnostic(readFileSync(new URL('../app.html',import.meta.url),'utf8'),assert);
});
