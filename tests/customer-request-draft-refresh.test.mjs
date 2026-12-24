import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const req = readFileSync(new URL('../modules/customer-requests.js',import.meta.url),'utf8');
const cab = readFileSync(new URL('../modules/customer-cabinet.js',import.meta.url),'utf8');

async function scenario(mount, eq, failedSubmit=false) {
  let epoch = 1, membership;
  let reads = 0, writes = 0;
  const listen = {};
  const doc = { createElement: () => box() };
  function box() {
    return { ownerDocument:doc, value:'', hidden:false, open:false,
      setAttribute(){}, after(){}, before(){}, addEventListener(){},
      replaceChildren(...options){ this.value = options[0]?.value ?? ''; },
      prepend(){}, append(){} };
  }
  const fields = { subject:{value:''}, body:{value:''} };
  const form = Object.assign(box(), { elements:fields, reset() { fields.subject.value = fields.body.value = ''; } });
  const requests = Object.assign(box(), {querySelector: key => ({form, ol:list, '[role=status]':reqStatus})[key]});
  const list=box(), reqStatus=box(), select=Object.assign(box(), {addEventListener:(name, fn)=>{listen[name]=fn}});
  const archive=Object.assign(box(), {querySelector:()=>box()});
  const panel=Object.assign(box(),{querySelector:key=>({
    'select':select, '[role=status]':status, '[data-customer-reports]':reports,
    '[data-customer-archive]':archive, '[data-customer-requests]':requests, '[data-customer-refresh]':refresh
  })[key]});
  const status=box(), reports=box(), refresh=box();
  const projects = [{project_id:'a', name:'A'}, {project_id:'b', name:'B'}];
  const accepted = {data:projects};
  membership = Promise.resolve(accepted);
  const ids=[], payloads=[];
  const db={rpc(name,args) {
    if(name==='sbuild_submit_customer_request'){ids.push(args.p_id);payloads.push(JSON.stringify(args));writes++;return Promise.resolve(writes===2?{data:args.p_id}:{error:Error('lost reply')});}
    if (name==='sbuild_customer_request_projects') { reads++; return membership; }
    if (name==='sbuild_customer_visible_projects') return Promise.resolve(accepted);
    if (name.startsWith('sbuild_customer_')) return Promise.resolve({data:[]});
    writes++; throw new Error('Unexpected write');
  }};
  const cabinet=mount({db,panel,getActor:()=> 'actor',getEpoch:()=>epoch});
  await cabinet.open();
  fields.subject.value='Новий запит';
  fields.body.value='Неопубліковані деталі';
  const flush=async()=>{for(let i=0;i<4;i++)await Promise.resolve();};
  const submit=()=>form.onsubmit({preventDefault(){}});
  if(failedSubmit){requests.open=true;submit();await flush();eq(writes,1);}
  let release;
  membership = new Promise(resolve=>{ release=resolve; });
  const opening = cabinet.open();
  release({error:new Error('connection failed')});
  await opening;
  eq(requests.hidden,true);
  eq(requests.open,false);
  membership = Promise.resolve(accepted);
  await cabinet.open();
  eq(fields.subject.value,'Новий запит');
  eq(fields.body.value,'Неопубліковані деталі');
  eq(requests.open,true);
  if(failedSubmit){
    eq(writes,1);
    submit();await flush();
    eq(writes,2);
    eq(ids[1],ids[0]);
    eq(payloads[1],payloads[0]);
    eq(fields.subject.value,'');
    eq(fields.body.value,'');
  }

  membership = new Promise(resolve=>{ release=resolve; });
  const stale = cabinet.open();
  membership = Promise.resolve(accepted);
  await cabinet.open();
  fields.subject.value='Новіша тема';
  release(accepted);
  await stale;
  eq(fields.subject.value,'Новіша тема');

  epoch++;
  await cabinet.open();
  eq(fields.subject.value,'');
  eq(fields.body.value,'');
  eq(requests.open,false);
  eq(reads,6);
  eq(writes,failedSubmit?2:0);
  if(failedSubmit){
    fields.subject.value='Лише A';
    fields.body.value='Не переносити до B';
    requests.open=true;submit();await flush();
    eq(writes,3);
    select.value='b';listen.change();await flush();
    eq(fields.subject.value,'');
    eq(fields.body.value,'');
    eq(writes,3);
  }
}

const mount = new Function('localizedUi', 'Option', 'AbortController', 'setTimeout', 'clearTimeout',
    req.replace(/^import[^\n]+\n/gm,'').replace(/^export /gm,'') +
    cab.replace(/^import[^\n]+\n/gm,'').replace(/^export /gm,'')+'\nreturn mountCustomerCabinet;')(
      () => ({text(){}, clear(){}}), function(_label,value){this.value=value;},
      AbortController, setTimeout, clearTimeout);

test('request draft survives a failed same-project refresh without restoring after an auth change', () => scenario(mount, assert.equal));
test('refresh retains an unresolved customer request and its original manual retry ID', () => scenario(mount, assert.equal, true));
