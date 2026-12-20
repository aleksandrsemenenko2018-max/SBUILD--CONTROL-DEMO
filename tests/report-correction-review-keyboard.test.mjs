import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mountReportDescriptionCorrections} from '../modules/work-report-description-corrections.js';

test('a confirmed report correction review preserves keyboard continuation without stealing focus', async () => {
 for (const outcome of ['confirmed','moved','refused']) {
  function node(tag) {return {tag,ownerDocument:doc,children:[],textContent:'',
   append(...items){this.children.push(...items);},
   replaceChildren(){if(this.children.some(child=>contains(child,doc.activeElement)))doc.activeElement=null;this.children=[];},
   setAttribute(){},focus(){doc.activeElement=this;}};}
  const contains=(node,element)=>node===element||node.children.some(child=>contains(child,element));
  const doc={createElement:node};
  const row=node('article'), outside=node('input'), ack=Promise.withResolvers(), refreshed=Promise.withResolvers();
  let reads=0;
  const writes=[];
  const record={id:'correction',status:'proposed',proposed_by:'worker',original_description:'old',replacement_description:'new',reason:'qa'};
  const query={select(){return this;},eq(){return this;},order(){return this;},async limit(){
   reads++;
   if(reads===2){refreshed.resolve();return {data:[{...record,status:'returned'}]};}
   return {data:[record]};
  }};
  mountReportDescriptionCorrections({from:()=>query,rpc(name,args){writes.push([name,args]);return ack.promise;}},row,
   {id:'report',project_id:'project'},{owner:true,actor:'owner',current:()=>true});
  const panel=row.children[0];panel.open=true;await panel.ontoggle();
  const [summary,status,list]=panel.children;
  const form=list.children[0].children.find(child=>child.tag==='form');
  const [label,,button]=form.children;
  label.children[0].value='Review reason';
  button.focus();
  form.onsubmit({preventDefault(){},submitter:button});
  form.onsubmit({preventDefault(){},submitter:button});
  assert.deepEqual(writes,[['sbuild_review_work_report_description_correction',
   {p_id:'correction',p_outcome:'returned',p_reason:'Review reason'}]]);
  assert.equal(doc.activeElement,button);
  if(outcome==='moved')outside.focus();
  ack.resolve(outcome==='refused'?{error:Error('refused')}:{data:'correction'});
  if(outcome==='refused') await new Promise(resolve=>setImmediate(resolve));
  else await refreshed.promise;
  assert.equal(doc.activeElement,outcome==='confirmed'?summary:outcome==='moved'?outside:button);
  assert.equal(reads,outcome==='refused'?1:2);
  if(outcome==='refused')assert.match(status.textContent,/Не вдалося підтвердити/u);
 }
});
