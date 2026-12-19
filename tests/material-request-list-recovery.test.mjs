import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const app=readFileSync(new URL('../app.html', import.meta.url),'utf8');

async function scenario(app, eq) {
  const fillEnd=app.indexOf('let version=0, displayedProject=null');
  const fillStart=app.lastIndexOf('const fill=',fillEnd);
  const version=app.slice(fillEnd,app.indexOf(';',fillEnd)+1);
  const core=app.slice(app.indexOf('function clearMaterialProject()',fillEnd),
    app.indexOf('\nasync function uploadReceipt(',fillEnd));
  const status={};
  const source=app.slice(app.indexOf('const writeMaterialStatus='),fillStart);
  const reload=app.split('\n').find(line=>line.startsWith('e("matReload").onclick='));
  const widgets={};
  function node() {
    const button={};
    return { options:[], value:'', classList:{add(){},toggle(){}}, replaceChildren(){this.options=[];this.value='';},
      add(option){if(!this.options.length)this.value=option.value;this.options.push(option);},
      append(child){this.row=child;}, querySelector(){return button;} };
  }
  const e=id=>widgets[id]??=(node());
  const projects=['a','b','c'].map(id=>({id,name:id}));
  let fails=false, defer=false, release, writes=0, reads=0;
  const sb={from(table){
    let project;
    const query={select:()=>query,eq:(_key,pid)=>{project=pid;return query;},order:()=>query,limit:()=>query,update:()=>{writes++;},
      then(resolve){
        if(table==='sbuild_material_requests'){
          reads++;
          if(defer&&project==='a'){release=resolve;return;}
        }
        if(fails&&table==='sbuild_material_requests')return resolve({error:Error('offline'),data:null});
        const data=table==='sbuild_zones'?[{id:'z',name:'Z'}]:
          table==='sbuild_material_requests'?[{id:'r',material_name:project,status:'requested'}]:[];
        return resolve({data});
      }};
    return query;
  },rpc(){writes++;}};
  const mount=new Function('e','projects','sb','Option','i18n','document',
    'hasPrivateExpenseAccess','user','authEpoch','profile','m',`
    let resetPrivateReceiptRows;
    const materialStatusKey=()=>null;
    const refreshCustody=()=>{}, refreshProcurement=()=>{}, refreshWarehousePrices=()=>{};
    const inventoryHistory={reset(){},sync(){}}, projectGuidance=inventoryHistory,
      constructionHelper=inventoryHistory,supplierDirectory=inventoryHistory;
    const describeRequestProgress=()=>null;
    const pendingMaterialRequests=new Set(), materialRequestKey=()=>'', appendReceiptActions=()=>{};
    const mountMaterialShipments=()=>{};
    `+source+app.slice(fillStart,fillEnd)+version+core+reload+'\nreturn {load,reset:resetPrivateReceiptRows,translateMaterialStatus};');
  const {load,reset,translateMaterialStatus}=mount(e,projects,sb,function(label,value){this.value=value;}, {setText(n,v){n.textContent=v;},setPlainText(n,v){n.textContent=v;}},
    {createElement:node},()=>false,{id:'worker'},1,{active:true,role:'worker'},status);
  fails=true;
  await load();
  eq(status.textContent,'offline');
  fails=false;
  await e('matReload').onclick();
  eq(status.textContent,'');
  fails=true;
  await load();
  translateMaterialStatus('requestCreated');
  fails=false;
  await e('matReload').onclick();
  eq(status.textContent,'materialForms.requestCreated');
  defer=true;
  const stale=load();
  await Promise.resolve();
  e('matProject').value='b';
  reset();
  await load();
  const visible=e('matRequests').row;
  release({error:Error('stale offline')});
  await stale;
  eq(status.textContent,'materialForms.requestCreated');
  eq(e('matRequests').row,visible);
  eq(reads,6);
  eq(writes,0);
}
test('manual request-list recovery clears only the current read failure',()=>scenario(app,assert.equal));
