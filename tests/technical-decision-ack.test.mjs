import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

async function verifyDecisionAcknowledgement(source,assert) {
 const start=source.indexOf('  async function save('), end=source.indexOf('  function render(',start);
 assert.ok(start>=0&&end>start);
 const pending=new Map([['ticket-a','id-a']]), events=[];
 let reply={data:'different-id'}, refreshes=0, resets=0, activeScope='project-a';
 const button={disabled:false}, form={reset(){resets++;}}, status={textContent:''};
 const ui={text(node,key){node.textContent=key;events.push(key);}};
 const {save}=new Function('sb','ui','status','pending','form','scope','refreshed',`
   let generation=0,saving=false;
   const current=()=>scope(), isCurrent=(active,request)=>active===scope()&&request===generation;
   async function refresh(){++generation;status.textContent='';refreshed();}
   ${source.slice(start,end)}
   return {save};
 `)({rpc:async()=>reply},ui,status,pending,form,()=>activeScope,()=>{refreshes++;});
 const propose=()=>save(button,'sbuild_propose_technical_decision',{p_id:'id-a'},
   {ticket:'ticket-a',success:'submitted'});
 await propose();
 assert.equal(status.textContent,'saveUnconfirmed');
 assert.equal(pending.get('ticket-a'),'id-a');
 assert.equal(resets,0);
 assert.equal(refreshes,0);
 reply={data:'id-a'};
 await propose();
 assert.equal(pending.has('ticket-a'),false);
 assert.equal(status.textContent,'submitted');
 assert.equal(resets,1);
 assert.equal(refreshes,1);
 activeScope='project-b';
 reply={data:null};
 await save(button,'sbuild_review_technical_decision',{p_proposal_id:'id-b'},{success:'reviewed'});
 assert.equal(status.textContent,'saveUnconfirmed');
 assert.equal(refreshes,1);
 reply={data:true};
 await save(button,'sbuild_review_technical_decision',{p_proposal_id:'id-b'},{success:'reviewed'});
 assert.equal(status.textContent,'reviewed');
 assert.equal(refreshes,2);
}

test('technical decision UI requires the exact proposal id or positive review acknowledgement',async()=>{
 await verifyDecisionAcknowledgement(readFileSync(new URL('../modules/technical-decisions.js',import.meta.url),'utf8'),assert);
});
