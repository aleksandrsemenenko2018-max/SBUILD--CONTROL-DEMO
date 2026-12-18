import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

test('returning a reviewed report keeps the keyboard on the still-visible status filter after the row leaves the list',async()=>{
  const source=readFileSync(new URL('../app.html',import.meta.url),'utf8')
    .match(/^function appendWorkReportReturnControls\(row,report,manager\)\{.*?^\}/ms)?.[0];
  assert.ok(source);
  const document={activeElement:null,createElement:tag=>control(tag)};
  const control=tag=>({tag,attrs:new Map(),
    setAttribute(key,value){this.attrs.set(key,value);},
    focus(){document.activeElement=this;},
    set disabled(value){this.isDisabled=value;if(value&&document.activeElement===this)document.activeElement=null;},
    get disabled(){return this.isDisabled;},
  });
  const filter=control('select');
  filter.value='submitted';
  const status=control('status');
  const owner={id:'reviewer'};
  const row={append(button){this.button=button;}};
  const calls=[];
  let release;
  const sb={rpc(method,args){calls.push({method,args});return new Promise(resolve=>{release=resolve;});}};
  const mount=new Function('document','user','i18n','prompt','sb','loadReports','$','const authEpoch=0;\n'+source+'\nreturn appendWorkReportReturnControls;')(
    document,owner,{translate:k=>k,setText(node,k){node.textContent=k;}},()=> 'Перевірити обсяг',
    sb,async()=>{if(document.activeElement===row.button)document.activeElement=null;row.button=null;},
    id=>id==='reportListStatus'?filter:status);
  const report={id:'selected',worker_id:'worker',status:'submitted',return_reason:null};
  mount(row,report,true);
  row.button.focus();
  const first=row.button.onclick();
  await row.button.onclick();
  assert.equal(calls.length,1);
  release({data:true});
  await first;
  assert.equal(document.activeElement,filter);
  assert.equal(filter.value,'submitted');
  assert.equal(status.textContent,'reportReview.returned');
  assert.deepEqual(calls[0],{method:'sbuild_return_work_report',args:{p_report_id:'selected',p_reason:'Перевірити обсяг'}});

  mount(row,{...report,id:'second'},true);
  row.button.focus();
  const second=row.button.onclick();
  const elsewhere=control('other');
  elsewhere.focus();
  release({data:true});
  await second;
  assert.equal(document.activeElement,elsewhere);
  assert.equal(calls.length,2);

  mount(row,{...report,id:'denied'},true);
  row.button.focus();
  const denied=row.button.onclick();
  release({error:new Error('Request denied')});
  await denied;
  assert.equal(document.activeElement,row.button);
  assert.equal(status.textContent,'reportReview.failure');
  assert.equal(row.button.attrs.get('aria-disabled'),'false');
});
