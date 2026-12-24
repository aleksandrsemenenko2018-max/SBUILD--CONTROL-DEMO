import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

test('an archived week stalled on weak network does not lock or replace the new week', async () => {
  const app=await readFile(new URL('../app.html',import.meta.url),'utf8');
  const clear=app.slice(app.indexOf('function clearClientReport(){'),app.indexOf('function clearClientChargeForm(){'));
  const action=app.slice(app.indexOf('clientSnapshot.onclick=async()=>'),app.indexOf('function downloadClientCsv('));
  assert.ok(clear.includes('clientVersion++')&&action.includes('sbuild_client_report_snapshots'));
  const request=[],render=[],identityResets=[];
  const mount=new Function('request','render','identityResets',`
    let clientVersion=0, clientReport=null;
    const first='2026-12-14', second='2026-12-21';
    const value={
      photoProject:{value:'project-a'},
      clientWeek:{value:first},
      clientEnd:{value:''},
      clientShowForeignPayments:{},clientForeignPaymentStatus:{},
    };
    const e=id=>value[id], profile={role:'owner',active:true};
    const document={activeElement:null},outside={};
    const attributes=new Map();
    const clientSnapshot={
      get disabled(){return Boolean(this.locked);},
      set disabled(value){this.locked=value;if(value&&document.activeElement===this)document.activeElement=null;},
      getAttribute:name=>attributes.get(name),
      removeAttribute:name=>attributes.delete(name),
      setAttribute:(name,value)=>attributes.set(name,value),
    },clientStatus={},clientPrint={},clientCsv={},clientXlsx={};
    const reportPayments={reset(){}},customerRecheckInbox=reportPayments,clientPurchasePlanEditor=reportPayments;
    const reportIdentity={reset(){identityResets.push(clientVersion);}};
    const resetCustomerSharing=()=>{};
    const locationCsv={classList:{add(){}}};
    const clientReceiptSelection={setContext(){}};
    const i18n={setText(node,key){node.textContent=key;},setPlainText(node,text){node.textContent=text;}};
    const clientResult={replaceChildren(){}},clientPhotos=clientResult,clientChargeList=clientResult;
    const selectedPhotos=new Map(),clientPhotoUrls=new Set();
    const clientHasRows=()=>true;
    const readClientReportSnapshot=(report,start)=>{
      if(report.start!==start)throw Error('wrong week');
      return report;
    };
    const renderClientPreview=()=>render.push(clientReport.start);
    const sb={from(table){
      const filters={};
      return {select(){return this;},eq(k,v){filters[k]=v;return this;},maybeSingle(){
        const reply=Promise.withResolvers();
        request.push({table,filters,reply});
        return reply.promise;
      }};
    }};
    ${clear}
    ${action}
    return {clientSnapshot, clientStatus, document, outside, first, second, setWeek(){value.clientWeek.value=second;clearClientReport();}};
  `);
  const view=mount(request,render,identityResets);
  const click=()=>view.clientSnapshot.disabled ? undefined : view.clientSnapshot.onclick();
  const a=click();
  assert.equal(view.clientSnapshot.disabled,true);
  view.setWeek();
  const b=click();
  assert.deepEqual(identityResets,[0,1,2]);
  assert.deepEqual(request.map(({table,filters})=>[table,filters]),[
    ['sbuild_client_report_snapshots',{project_id:'project-a',week_start:view.first}],
    ['sbuild_client_report_snapshots',{project_id:'project-a',week_start:view.second}],
  ]);
  request[0].reply.resolve({data:{report:{start:view.first}}});
  await a;
  assert.equal(view.clientSnapshot.disabled,true);
  assert.deepEqual(render,[]);
  request[1].reply.resolve({data:{report:{start:view.second}}});
  await b;
  assert.equal(view.clientSnapshot.disabled,false);
  assert.deepEqual(render,[view.second]);
  const {clientSnapshot, clientStatus, document, outside}=view;
  document.activeElement=clientSnapshot;
  const failed=clientSnapshot.onclick();
  assert.equal(document.activeElement,clientSnapshot);
  assert.equal(clientSnapshot.disabled,false);
  assert.equal(clientSnapshot.getAttribute('aria-disabled'),'true');
  await clientSnapshot.onclick();
  assert.equal(request.length,3);
  request[2].reply.resolve({error:new Error('network')});
  await failed;
  assert.equal(clientStatus.textContent,'clientCharge.archiveUnavailable');
  assert.equal(document.activeElement,clientSnapshot);
  assert.equal(clientSnapshot.getAttribute('aria-disabled'),undefined);
  const moved=clientSnapshot.onclick();
  document.activeElement=outside;
  request[3].reply.resolve({data:{report:{start:view.second}}});
  await moved;
  assert.equal(clientStatus.textContent,'clientCharge.archiveOpened');
  assert.equal(document.activeElement,outside);
  assert.deepEqual(identityResets,[0,1,2,3,4]);
});
