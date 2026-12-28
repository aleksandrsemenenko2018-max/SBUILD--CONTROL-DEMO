import assert from 'node:assert/strict';import test from 'node:test';import {readFile} from 'node:fs/promises';import {mountAppLanguage} from '../modules/app-language.js';
test('confirmed synthetic invitation localizes status and code without changing link or resurrecting it',async()=>{
 const app=await readFile(new URL('../app.html',import.meta.url),'utf8');const nodes={};
 for(const id of ['inviteForm','inviteResult','inviteLink','inviteShare','inviteProject','status','copyInvite']){const attrs={};nodes[id]={textContent:'',value:id==='inviteProject'?'synthetic-object':'',childElementCount:0,attrs,classList:{add(){},remove(){}},setAttribute(k,v){attrs[k]=v},getAttribute(k){return attrs[k]},removeAttribute(k){delete attrs[k]}}}
 const doc={documentElement:{},querySelectorAll(s){return s==='[data-i18n]'?Object.values(nodes).filter(n=>n.attrs['data-i18n']):[]},addEventListener(){},removeEventListener(){}};
 const i18n=mountAppLanguage({document:doc,storage:null});i18n.setLanguage('en');
 const $=id=>nodes[id],status=s=>i18n.setPlainText($('status'),s),err=e=>status(String(e)),calls=[];
 const sb={functions:{invoke:async(n,p)=>{calls.push([n,p]);return {data:{code:'SYN-CODE',token:'synthetic-token'}}}}};
 class FormData{get(k){return ({role:'worker',term:'permanent'})[k]}}
 const location={origin:'https://example.invalid',pathname:'/app.html'};
 const start=app.indexOf('function clearInviteShare(){'),end=app.indexOf('$("sendTelegram").onclick=',start);assert.ok(start>=0&&end>start);
 Function('$','i18n','status','err','sb','FormData','location','let inviteCreateSequence=0;\n'+app.slice(start,end))($,i18n,status,err,sb,FormData,location);
 await nodes.inviteForm.onsubmit({preventDefault(){},target:{}});
 assert.equal(nodes.inviteResult.textContent,'Code: SYN-CODE · valid for 48 hours');assert.match(nodes.status.textContent,/^Invitation created/);
 const link='https://example.invalid/app.html#invite=synthetic-token';assert.equal(nodes.inviteLink.value,link);i18n.setLanguage('ru');assert.equal(nodes.inviteResult.textContent,'Код: SYN-CODE · действует 48 часов');assert.equal(nodes.inviteLink.value,link);
 nodes.inviteForm.onchange();i18n.setLanguage('uk');assert.equal(nodes.inviteResult.textContent,'');assert.equal(nodes.inviteLink.value,'');assert.match(nodes.status.textContent,/^Роль або об’єкт змінено/);assert.deepEqual(calls,[['sbuild-invitations',{body:{action:'create',role:'worker',project_id:'synthetic-object'}}]]);
});
