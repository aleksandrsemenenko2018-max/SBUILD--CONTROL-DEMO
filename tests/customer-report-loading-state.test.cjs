const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const path=require('node:path');
const test=require('node:test');

test('switching customer project keeps the current report loading status until it settles',async()=>{
 const source=readFileSync(path.join(__dirname,'../modules/customer-cabinet.js'),'utf8');
 const scope=source.slice(source.indexOf('  async function loadReports()'),source.indexOf('  async function boundedCustomerRead'));
 const pending=new Map(), select={value:'A'}, status={};
 const node=()=>({items:[],append(...x){this.items.push(...x);},prepend(x){this.items.unshift(x);},replaceChildren(){this.items=[];}});
 const result=node();
 const fixture={
  contentTimeoutMs:100,select,status,result,getActor:()=> 'client-fixture',customerRequests:{sync(){}},getEpoch:()=>1,clearArchive(){},
  boundedCustomerRead:(route,{p_project_id:id})=>route.includes('archive')?Promise.resolve({data:[]}):new Promise(resolve=>pending.set(id,resolve)),
  ui:{clear(el){el.key='';},text(el,key){el.key=key;}},
  panel:{ownerDocument:{createElement:node}}, renderPublishedProgress:()=>node(),readClientReportSnapshot:report=>report,
  renderClientReport:()=>node(),appendCustomerRechecks(){},db:{},
 };
 const load=Function(...Object.keys(fixture),'let generation=0,unattachedRequestDraft;\n'+scope+'\nreturn loadReports;')(...Object.values(fixture));
 const old=load();
 select.value='B';
 const current=load();
 assert.equal(status.key,'loadingReports');
 pending.get('A')({data:[]});
 await old;
 assert.equal(status.key,'loadingReports');
 pending.get('B')({data:[{week_start:'2026-12-14',report:{period:{start:'2026-12-14',end:'2026-12-20'},groups:[]}}]});
 await current;
 assert.equal(status.key,'');
 assert.equal(result.items.length,2);
});
