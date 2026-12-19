import assert from 'node:assert/strict';
import test from 'node:test';
import { validateSmokeConfig, runRoleSmoke } from '../scripts/private-role-smoke.mjs';

const fixtures=['owner','worker','client'].map((role,i)=>({
 role,userId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa'+i,email:role+'@example.invalid',
 password:'test-password-only',localizedRoleLabel:role,
}));
const conf = { preview:'https://preview.example.invalid/app.html',authOrigin:'https://auth.example.invalid',
 expectedAppSha256:'a'.repeat(64),syntheticOnly:true,fixtures };
test('role smoke requires a pinned HTTPS build and distinct synthetic roles',()=>{
 const normalized=validateSmokeConfig(conf);
 assert.equal(validateSmokeConfig(normalized).authOrigin,'https://auth.example.invalid');
 assert.throws(()=>validateSmokeConfig({...conf,preview:'http://example.invalid/app.html'}),/HTTPS/);
 assert.throws(()=>validateSmokeConfig({...conf,preview:'https://example.invalid/app.html?operator=incorrect'}),/HTTPS/);
 assert.throws(()=>validateSmokeConfig({...conf,expectedAppSha256:''}),/checksum/);
 assert.throws(()=>validateSmokeConfig({...conf,syntheticOnly:false}),/checksum/);
 assert.throws(()=>validateSmokeConfig({...conf,fixtures:[fixtures[0],fixtures[1],fixtures[0]]}),/distinct/);
});

test('wrong preview stops before any Auth form is entered', async ()=>{
 let cleaned=false;
 const browser={async newContext(){
   return {
     async route(){},async routeWebSocket(){},async addInitScript(){},async close(){cleaned=true;},
     async newPage(){return {setDefaultTimeout(){},async goto(){return {ok:()=>true,body:()=>Buffer.from('untrusted')}},
       url:()=>conf.preview,locator(){ throw Error('must not enter credentials'); },
     };},
   };
 }};
 assert.deepEqual(await runRoleSmoke(browser,conf),[
   {role:'owner',ok:false,reason:'preview access or pinned build differs'},
 ]);
 assert.ok(cleaned);
});
