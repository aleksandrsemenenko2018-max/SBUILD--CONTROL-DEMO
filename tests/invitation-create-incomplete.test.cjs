const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const test=require('node:test');

test('incomplete invitation create acknowledgement leaves existing selection and does not show success',async()=>{
 const source=fs.readFileSync(path.join(__dirname,'../app.html'),'utf8');
 const marker='let inviteCreateSequence=0;';
 const start=source.indexOf(marker),end=source.indexOf('$("copyInvite").onclick', start);
 assert.ok(start>=0&&end>start);
 const {translateAppText}=await import('../modules/app-language.js');
 const nodes={status:{},inviteForm:{},inviteResult:{},inviteLink:{},inviteProject:{value:'fixture-project'},
  inviteShare:{classList:{add(){this.hidden=true;},remove(){this.hidden=false;}}}};
 const errors=[],notices=[];
 const translate=(key,params)=>translateAppText('uk',key,params);
 const i18n={translate,setPlainText(node,text){node.textContent=text;},setText(node,key,params){node.textContent=translate(key,typeof params==='function'?params(translate):params);if(node===nodes.status)(key==='status.error'?errors:notices).push(node.textContent);}};
 const db={functions:{invoke:async(name,{body})=>{
  assert.equal(name,'sbuild-invitations');
  assert.equal(body.role,'worker');
  assert.equal(body.project_id,'fixture-project');
  return {data:{code:'fixture-code'}};
 }}};
 const form={role:'worker',term:'permanent'};
 Function('$','sb','status','err','FormData','location','i18n',source.slice(start,end))(
  id=>nodes[id],db,x=>notices.push(x),x=>errors.push(x),
  class{constructor(target){this.target=target;}get(key){return this.target[key];}},
  {origin:'https://example.invalid',pathname:'/app.html'},i18n);
 await nodes.inviteForm.onsubmit({target:form,preventDefault(){}});
 assert.equal(nodes.inviteShare.classList.hidden,true);
 assert.equal(nodes.inviteResult.textContent,'');
 assert.equal(nodes.inviteLink.value,'');
 assert.equal(nodes.inviteProject.value,'fixture-project');
 assert.equal(form.role,'worker');
 assert.equal(notices.length,1);
 assert.equal(errors.length,1);
});
