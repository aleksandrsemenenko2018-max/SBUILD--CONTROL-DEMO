import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mountAppLanguage } from '../modules/app-language.js';
import { mountClientReportIdentity } from '../modules/client-report-identity-ui.js';

class Element {
  constructor(doc) { this.ownerDocument=doc; this.children=[]; this.events={}; this.value=''; this.attrs=new Map(); }
  append(...children) { this.children.push(...children); }
  after(value) { this.next=value; }
  get childElementCount() {return this.children.length;}
  setAttribute(k,v) {this.attrs.set(k,v);}
  getAttribute(k) {return this.attrs.get(k)??null;}
  removeAttribute(k) {this.attrs.delete(k);}
  replaceChildren() { this.children=[]; }
  addEventListener(name,fn) { this.events[name]=fn; }
  fire(name) { return this.events[name]({preventDefault(){}}); }
}
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('owner open is read-only; stale scope is ignored, and lost ACK repeats exact explicit choice', async()=>{
  const doc={createElement:()=>new Element(doc)}, anchor=new Element(doc);
  let scope={actor:id(1),projectId:id(2),start:'2025-07-01',end:'2025-07-09'};
  const pendingReads=[], writes=[];
  const sb={rpc(name,args,opts){
    if(name==='sbuild_client_report_identity_context') {
      assert.equal(opts.get,true);
      return new Promise(resolve=>pendingReads.push([args,resolve]));
    }
    assert.equal(name,'sbuild_issue_client_report_identity');
    writes.push(args);
    return writes.length===1 ? Promise.reject(new Error('lost reply')) : Promise.resolve({data:id(6)});
  }};
  const ui=mountClientReportIdentity({sb,sibling:anchor,getScope:()=>scope,createOperationId:()=>id(5)});
  const panel=anchor.next, [,status,,form]=panel.children;
  const [label,submit]=form.children, select=label.children[1];
  const show=()=>{ ui.show(); panel.open=true; panel.fire('toggle'); };
  const respond=(from, data)=>from[1]({data:{projectId:from[0].p_project_id,start:from[0].p_start,end:from[0].p_end,...data}});
  show();
  const stale=pendingReads.shift();
  ui.reset(); scope={ ...scope, projectId:id(3) }; show();
  respond(stale,{status:'not-issued',candidates:[]}); await tick();
  assert.equal(form.hidden,true);
  respond(pendingReads.shift(),{status:'not-issued',candidates:[
    {reportId:id(4),start:'2025-06-25',end:'2025-07-03',issuedAt:'2025-07-04T00:00:00Z'}
  ]}); await tick();
  assert.equal(submit.disabled,true);
  await form.fire('submit'); assert.deepEqual(writes,[]);
  select.value=id(4); select.fire('change'); await form.fire('submit');
  assert.equal(writes.length,1);
  assert.equal(select.disabled,true);
  const retry=form.fire('submit'); await tick();
  assert.deepEqual(writes,[writes[0],writes[0]]);
  assert.equal(writes[0].p_operation_id,id(5));
  assert.equal(writes[0].p_predecessor_id,id(4));
  assert.equal(writes[0].p_confirm_none,false);
  respond(pendingReads.shift(),{status:'issued',reportId:id(6),predecessor:{status:'confirmed-reference',reportId:id(4)}});
  await retry;
  assert.equal(form.hidden,true);
  assert.match(status.textContent,new RegExp(id(6)));
});

test('identity language repaint preserves selected predecessor and issued IDs without another RPC',async()=>{
  const nodes=[];
  const doc={documentElement:{},createElement(){const node=new Element(doc);nodes.push(node);return node;},
    addEventListener(){},querySelectorAll(selector){return nodes.filter(n=>selector.startsWith('[data-')&&n.getAttribute(selector.slice(1,-1))!==null);}};
  const anchor=new Element(doc),lang=mountAppLanguage({document:doc,storage:null});
  const scope={actor:id(1),projectId:id(2),start:'2025-07-01',end:'2025-07-09'};
  const candidate={reportId:id(4),start:'2025-06-25',end:'2025-07-03',issuedAt:'2025-07-04T00:00:00Z'};
  const writes=[],reads=[];
  const sb={rpc(name,args){
    if(name==='sbuild_client_report_identity_context'){
      reads.push(args);return Promise.resolve({data:{...scope,...(writes.length?{status:'issued',reportId:id(6),predecessor:{status:'confirmed-reference',reportId:id(4)}}:{status:'not-issued',candidates:[candidate]})}});
    }
    assert.equal(name,'sbuild_issue_client_report_identity');writes.push(args);return Promise.resolve({data:id(6)});
  }};
  const ui=mountClientReportIdentity({sb,sibling:anchor,getScope:()=>scope,createOperationId:()=>id(5)});
  const panel=anchor.next,[summary,status,,form]=panel.children,[label]=form.children,[caption,select]=label.children;
  ui.show();panel.open=true;await panel.fire('toggle');await tick();
  select.value=id(4);select.fire('change');
  lang.setLanguage('en');
  assert.equal(summary.textContent,'Issued report identifier');assert.equal(caption.textContent,'Previous issued report');
  assert.equal(select.children[1].textContent,'There is no previous report');assert.equal(select.value,id(4));
  assert.equal(reads.length,1);assert.equal(writes.length,0);
  await form.fire('submit');
  assert.equal(writes[0].p_predecessor_id,id(4));assert.equal(writes[0].p_operation_id,id(5));
  assert.equal(status.textContent,'Issued: '+id(6)+'. Previous: '+id(4));
  lang.setLanguage('ru');
  assert.equal(status.textContent,'Выдано: '+id(6)+'. Предыдущий: '+id(4));
  assert.equal(form.hidden,true);assert.equal(reads.length,2);assert.equal(writes.length,1);
  ui.reset();lang.setLanguage('uk');assert.equal(status.textContent,'');
});
