import assert from 'node:assert/strict';
import test from 'node:test';
import {mountAppLanguage} from '../modules/app-language.js';
import {mountClientReportReceipts} from '../modules/client-report-receipts.js';
import {mountOperationPublication} from '../modules/client-operation-publication-ui.js';

function fixture(){
 const nodes=new Set();
 const doc={documentElement:{},querySelectorAll(s){const key=s.slice(1,-1);return [...nodes].filter(n=>n.getAttribute(key))},addEventListener(){}};
 function node(){
 const attrs=new Map(), children=[];
 const n={ownerDocument:doc,children,childElementCount:0,value:'',textContent:'',checked:false,isConnected:true,hidden:false,disabled:false,open:false,
  setAttribute(k,v){attrs.set(k,v)},getAttribute(k){return attrs.get(k)},removeAttribute(k){attrs.delete(k)},
  replaceChildren(...items){children.splice(0,children.length,...items);this.value=items[0]?.value??''},append(...items){children.push(...items)},add(o){children.push(o)},get options(){return children},querySelectorAll(){return []},querySelector(){return null},addEventListener(k,f){this[k]=f},insertBefore(e,ref){children.splice(children.indexOf(ref),0,e)}};
 nodes.add(n);return n;
 }
 doc.createElement=()=>node();
 globalThis.document=doc; globalThis.Option=function(t,v){const n=node();n.textContent=t;n.value=v;return n};
 const lang=mountAppLanguage({document:doc,storage:null});
 function receiptPanel(){const root=node(),status=node(),rows=node();root.querySelector=s=>({'[data-receipt-status]':status,'[data-receipt-rows]':rows}[s]);return {root,status,rows}}
 return {lang,node,receiptPanel};
}

test('receipt captions and recovery status relocalize without another read or download',async()=>{
 const {lang,receiptPanel}=fixture();
 const {root,status,rows}=receiptPanel();
 let reads=0,downloads=0;
 const selector=mountClientReportReceipts(root,{list:async()=>{reads++;return [{document_type:'invoice',storage_path:'p/a.png',receipt_date:'2026-12-20',receipt_id:'r'}]},download:async()=>{downloads++;throw Error('transient')},isOwner:()=>true,onChange:()=>{}});
 selector.setContext({projectId:'p',start:'2026-12-20'});root.open=true;
 await root.toggle();
 const [button,message]=rows.children[0].children;
 assert.equal(button.textContent,'Переглянути рахунок 1 · 2026-12-20');
 await button.onclick();
 lang.setLanguage('en');
 assert.equal(button.textContent,'Preview invoice 1 · 2026-12-20');
 assert.equal(message.textContent,'Could not load or read the document image.');
 lang.setLanguage('ru');
 assert.equal(button.textContent,'Просмотреть счёт 1 · 2026-12-20');
 assert.equal(reads,1);assert.equal(downloads,1);
});
test('publication choice and confirmed feedback relocalize without losing operation ID or a new RPC',async()=>{
 const {lang,node,receiptPanel}=fixture();
 const {root:receipt}=receiptPanel();
 const root=node(),load=node(),submit=node(),operations=node(),workType=node(),charges=node(),status=node();
 root.querySelector=s=>({'[data-publication-load]':load,'[data-publication-submit]':submit,'select':operations,'[data-publication-work-type]':workType,'[data-publication-charges]':charges,'[data-publication-status]':status,'[data-publication-receipts]':receipt}[s]);
 let reads=0,writes=0;
 mountOperationPublication({root,db:{rpc:async(name,args)=>name==='sbuild_client_operations_for_review'?(reads++,{data:[{description:'Не перекладати',operation_id:'id1',reviewed_at:'date'}]}):(writes++,assert.equal(args.operation,'id1'),{data:false})},getContext:()=>({project:'p',start:'a',end:'b'}),readCharges:async()=>[],download:async()=>{},refreshReport:async()=>{}});
 await load.onclick();operations.value='id1';
 lang.setLanguage('en');
 assert.equal(operations.children[0].textContent,'Choose an operation');
 assert.equal(operations.children[1].textContent,'Не перекладати');
 assert.equal(operations.value,'id1');
 await submit.onclick();
 assert.match(status.textContent,/No duplicate/);
 lang.setLanguage('ru');
 assert.match(status.textContent,/Повторная запись не создана/);
 assert.equal(operations.value,'id1');assert.equal(reads,1);assert.equal(writes,1);
});
