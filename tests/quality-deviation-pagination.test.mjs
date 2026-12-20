import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mountQualityDeviations} from '../modules/quality-deviations.js';

test('older deviations append with an exact cursor and preserve pending review input',async()=>{
 const el=tag=>({tag,children:[],events:{},style:{},isConnected:true,append(...nodes){this.children.push(...nodes);},replaceChildren(){this.children=[];},setAttribute(){},addEventListener(k,fn){this.events[k]=fn;}});
 const host=el('article');host.ownerDocument={createElement:el};
 const time='2026-12-14T01:00:00.654321+00:00';
 const key=i=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0');
 const rows=Array.from({length:101},(_,i)=>({id:key(101-i),proposed_at:time,description:'QA '+(101-i),status:'proposed',proposed_by:'worker'}));
 const reads=[],writes=[];let active=true,reply,failPage=true;
 const sb={from(name){assert.equal(name,'sbuild_quality_deviation_history');const path=[];
  const query={select:()=>query,eq(...args){path.push(args);return query;},order(...args){path.push(args);return query;},or(value){path.push(['or',value]);return query;},
   async limit(n){reads.push([...path,['limit',n]]);if(path.length===3)return {data:rows};if(failPage){failPage=false;return {error:Error('offline')};}return new Promise(resolve=>{reply=resolve;});}};return query;
 },async rpc(name,args){writes.push([name,args]);return {data:false};}};
 mountQualityDeviations({sb,host,checklist:{id:'checklist'},manager:true,actor:'manager',isCurrent:()=>active});
 const panel=host.children[0];panel.open=true;await panel.events.toggle();const [,list,,status,older]=panel.children;
 assert.equal(list.children.length,100);assert.equal(older.hidden,false);assert.equal(reads.length,1);
 const initial=list.children[0],firstReason=initial.children[1].children[0].children[1];firstReason.value='Pending note';firstReason.events.input();
 await older.onclick();assert.match(status.textContent,/недоступні/u);assert.equal(list.children[0],initial);
 const page=older.onclick();await older.onclick();assert.equal(reads.length,3);reply({data:[rows[99],rows[100]]});await page;
 assert.deepEqual(reads[2],[['checklist_id','checklist'],['proposed_at',{ascending:false}],['id',{ascending:false}],['or','proposed_at.lt."'+time+'",and(proposed_at.eq."'+time+'",id.lt.'+key(2)+')'],['limit',101]]);
 assert.equal(firstReason.value,'Pending note');assert.equal(list.children[0],initial);assert.equal(list.children.length,101);assert.equal(older.hidden,true);
 const oldForm=list.children[100].children[1];oldForm.children[0].children[1].value='Older QA reason';await oldForm.onsubmit({preventDefault(){},submitter:oldForm.children[2]});
 assert.deepEqual(writes,[['sbuild_review_quality_deviation',{p_id:key(1),p_outcome:'returned',p_reason:'Older QA reason'}]]);
 await panel.events.toggle();const delayed=older.onclick();active=false;reply({data:[rows[100]]});await delayed;assert.equal(list.children.length,100);
});
