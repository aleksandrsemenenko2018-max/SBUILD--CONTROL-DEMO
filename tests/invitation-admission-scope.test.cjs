const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const test=require('node:test');

test('late invitation admission refusal is not shown after leaving the invite section',async()=>{
 const source=fs.readFileSync(path.join(__dirname,'../app.html'),'utf8');
 const handler=source.indexOf('$("redeemForm").onsubmit='), sequence=source.lastIndexOf('let inviteAdmissionSequence=0;',handler);
 const end=source.indexOf('\nconst privateDrawingProject',handler);
 assert.ok(handler>=0&&end>handler);
 let resolve,hidden=false;
 const requests=new Promise(done=>{resolve=done;});
 const disclosure={open:true},errors=[],statuses=[];
 const form={closest:()=>disclosure};
 const nodes={redeemForm:form,invite:{classList:{contains:()=>hidden}}};
 Function('$','sb','FormData','err','status','inviteToken','authEpoch',source.slice(sequence<0?handler:sequence,end))(
  id=>nodes[id],{functions:{invoke:()=>requests}},class{get(){return 'fixture';}},
  error=>errors.push(error),notice=>statuses.push(notice),'',1);
 const pending=form.onsubmit({target:form,preventDefault(){}});
 hidden=true;
 disclosure.open=false;
 resolve({error:Error('synthetic refusal')});
 await pending;
 assert.deepEqual(errors,[]);
 assert.deepEqual(statuses,[]);
});
