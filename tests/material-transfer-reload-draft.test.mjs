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
  const widgets={};
  function node() {
    const button={};
    return { options:[], value:'', classList:{add(){},toggle(){}}, replaceChildren(){this.options=[];this.value='';},
      add(option){if(!this.options.length)this.value=option.value;this.options.push(option);},
      append(){}, querySelector(){return button;} };
  }
  const e=id=>widgets[id]??=(node());
  const projects=['a','b','c'].map(id=>({id,name:id}));
  let fails=false, available=true, writes=0;
  const sb={from(table){
    const query={select:()=>query,eq:()=>query,order:()=>query,limit:()=>query,update:()=>{writes++;},
      then(resolve){
        if(fails&&table==='sbuild_material_requests')return resolve({error:Error('offline'),data:null});
        const data=table==='sbuild_zones'?[{id:'z',name:'Z'}]:
          table==='sbuild_material_requests'&&available?[{id:'r',material_name:'Test',status:'approved'}]:[];
        return resolve({data});
      }};
    return query;
  },rpc(){writes++;}};
  const mount=new Function('e','projects','sb','Option','i18n','document',
    'hasPrivateExpenseAccess','user','authEpoch','profile',`
    let resetPrivateReceiptRows;
    const materialStatusKey=()=>null;
    const refreshCustody=()=>{}, refreshProcurement=()=>{}, refreshWarehousePrices=()=>{};
    const inventoryHistory={reset(){},sync(){}}, projectGuidance=inventoryHistory,
      constructionHelper=inventoryHistory,supplierDirectory=inventoryHistory;
    const writeMaterialStatus=()=>{}, describeRequestProgress=()=>null;
    const pendingMaterialRequests=new Set(), materialRequestKey=()=>'', appendReceiptActions=()=>{};
    const mountMaterialShipments=()=>{};
    `+app.slice(fillStart,fillEnd)+version+core+'\nreturn {load,reset:resetPrivateReceiptRows};');
  const {load,reset}=mount(e,projects,sb,function(label,value){this.value=value;}, {setText(){},setPlainText(node,value){node.textContent=value;}},
    {createElement:node},()=>false,{id:'foreman'},1,{active:true,role:'foreman'});
  const selects=['matZone','matDest','matMoveRequest'];
  const choose=()=>selects.forEach((id,i)=>{e(id).value=['z','c','r'][i];});
  const values=()=>selects.map(id=>e(id).value).join('|');
  await load();
  choose();
  e('matMoveForm').quantity='4.5';
  fails=true;
  await load();
  eq(values(),'||');
  eq(e('matMoveForm').querySelector('button').disabled,true);
  fails=false;
  await load();
  eq(values(),'z|c|r');
  eq(e('matMoveForm').quantity,'4.5');

  fails=true;
  await load();
  fails=false;
  available=false;
  const removedDestination=projects.pop();
  await load();
  eq(values(),'z||');

  projects.push(removedDestination);
  available=true;
  await load();
  choose();
  fails=true;
  await load();
  e('matProject').value='b';
  reset();
  fails=false;
  await load();
  eq(values(),'||');
  eq(writes,0);
}

test('manual material reload restores an eligible transfer draft without submitting it', () => scenario(app,assert.equal));
