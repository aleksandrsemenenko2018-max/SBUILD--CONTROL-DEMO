import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {validateSmokeConfig,runRoleSmoke} from '../scripts/private-role-smoke.mjs';
test('five-role read-only smoke requires explicit selection and verifies each exact role in a fake browser',async()=>{
 const body=Buffer.from('synthetic preview');
 const roles=['owner','worker','client','foreman','accountant'];
 const fixtures=roles.map((role,i)=>({role,userId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa'+i,email:role+'@example.invalid',password:'unused-fake-password',localizedRoleLabel:role}));
 const pins={preview:'https://preview.example.invalid/app.html',authOrigin:'https://auth.example.invalid',expectedAppSha256:createHash('sha256').update(body).digest('hex'),syntheticOnly:true};
 assert.throws(()=>validateSmokeConfig({...pins,fixtures}),/exact distinct/);
 assert.throws(()=>validateSmokeConfig({...pins,roleSet:'five-role',fixtures:fixtures.slice(0,3)}),/exact distinct/);
 assert.throws(()=>validateSmokeConfig({...pins,roleSet:'five-role',fixtures:fixtures.map(x=>x.role==='client'?{...x,role:'customer'}:x)}),/Invalid synthetic/);
 assert.equal(validateSmokeConfig({...pins,fixtures:fixtures.slice(0,3)}).roleSet,undefined);
 const raw={...pins,roleSet:'five-role',fixtures};
 assert.equal(validateSmokeConfig(raw).roleSet,'five-role');
 const tokenUrl=pins.authOrigin+'/auth/v1/token?grant_type=password';
 function fake(wrongRole){
  let sessions=0,closed=0,posts=0;
  return {stats:()=>({sessions,closed,posts}),async newContext(){
   const fixture=fixtures[sessions++];let handler;
   const actual=wrongRole===fixture.role?'worker':fixture.role;
   const response={status:()=>200,ok:()=>true,url:()=>tokenUrl,request:()=>({method:()=> 'POST'}),json:async()=>({user:{id:fixture.userId}})};
   const route={request:()=>({method:()=> 'POST',url:()=>tokenUrl}),fetch:async()=>{posts++;return response},fulfill(){},abort(){assert.fail('token should be allowed')}};
   const page={setDefaultTimeout(){},goto:async()=>({ok:()=>true,body:async()=>body}),url:()=>pins.preview,
    waitForResponse:async()=>response,
    locator(selector){return {waitFor:async()=>{},fill:async()=>{},first(){return this},click:async()=>handler(route),
       getAttribute:async()=>actual,isVisible:async()=>selector==='#workspace'?actual!=='client':selector==='#sbuildCustomerCabinet'?actual==='client':selector==='#ownerDashboardContents'?actual==='owner':false};}};
   return {routeWebSocket:async()=>{},route:async(_p,fn)=>{handler=fn},addInitScript:async()=>{},newPage:async()=>page,close:async()=>{closed++}};
  }};
 }
 let browser=fake();let report=await runRoleSmoke(browser,raw);
 assert.deepEqual(report,roles.map(role=>({role,ok:true})));
 assert.deepEqual(browser.stats(),{sessions:5,closed:5,posts:5});
 browser=fake('accountant');report=await runRoleSmoke(browser,raw);
 assert.deepEqual(report.at(-1),{role:'accountant',ok:false,reason:'wrong role view'});
 assert.equal(browser.stats().closed,5);
 const preflight=readFileSync(new URL('../scripts/private-acceptance-preflight.mjs',import.meta.url),'utf8');
 assert.match(preflight,/roles.length===cfg.fixtures.length&&roles.every/);
});
