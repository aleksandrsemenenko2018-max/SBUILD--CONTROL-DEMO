import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

test('a rejected old stock read cannot report failure after retrying the same project', async () => {
  const app=await readFile(new URL('../app.html',import.meta.url),'utf8');
  const load=app.slice(app.indexOf('async function load(refreshCustodyPanel=true){'),app.indexOf('async function uploadReceipt('));
  const bindings=app.split('\n').find(line=>line.startsWith('let version=0, displayedProject=null,'));
  const reload=app.split('\n').find(line=>line.startsWith('e("matReload").onclick='));
  assert.ok(load.includes('sbuild_inventory_balances')&&reload&&bindings);
  const statuses=[], requests=[];
  const mount=new Function('statuses','requests',`
   const user={id:'synthetic-worker'},authEpoch=1,profile={role:'worker',active:true};
   const projects=[{id:'a'},{id:'b'}], pendingMaterialRequests=new Set();
   ${bindings}
   const materialRequestKey=(...parts)=>JSON.stringify(parts);
   const nodes=new Map();
   function element(tag) {
     const node={tag,value:'',textContent:'',children:[],
       append(...children){this.children.push(...children);},
       replaceChildren(...children){this.children=children;},
       classList:{toggle(){}},querySelector(){return {disabled:false};}};
     const add=type=>{const child=element(type);node.append(child);return child;};
     node.createTHead=()=>add('thead');
     node.createTBody=()=>add('tbody');
     node.insertRow=()=>add('tr');
     node.insertCell=()=>add('td');
     return node;
   }
   const document={createElement:element};
   const i18n={setText:(node,key)=>{node.textContent=key;}};
   function e(id) {
     if(!nodes.has(id))nodes.set(id,element(id));
     return nodes.get(id);
   }
   const fill=()=>{}, hasPrivateExpenseAccess=()=>false, refreshProcurement=()=>{},refreshCustody=()=>{},refreshWarehousePrices=()=>{};
   const inventoryHistory={sync(){}}, projectGuidance=inventoryHistory, constructionHelper=inventoryHistory,supplierDirectory=inventoryHistory;
   const resetPrivateReceiptRows=()=>{version++;displayedProject=null;};
   const writeMaterialStatus=message=>statuses.push(message);
   const sb={from(table){
     const req={table};
     const api={select(){return this;},eq(key,value){req[key]=value;return this;},order(){return this;},limit(){return this;},
       then(resolve,reject){
         if(table!=='sbuild_inventory_balances')return Promise.resolve({data:[]}).then(resolve,reject);
         const reply=Promise.withResolvers();
         requests.push({...req,reply});
         return reply.promise.then(resolve,reject);
       }};
     return api;
   }};
   ${load}
   ${reload}
   return {e};
  `);
  const {e}=mount(statuses,requests);
  const currentStockRow=()=>e('matStock').children[0].children[1].children[0].children.map(cell=>cell.textContent);
  async function click(project) {
    e('matProject').value=project;
    const loaded=e('matReload').onclick();
    await Promise.resolve();
    return {loaded,request:requests.at(-1)};
  }
  const oldA=await click('a');
  const b=await click('b'); b.request.reply.resolve({data:[{material_name:'B',quantity:3,unit:'kg'}]}); await b.loaded;
  const newA=await click('a'); newA.request.reply.resolve({data:[{material_name:'A new',quantity:6,unit:'kg'}]}); await newA.loaded;
  assert.deepEqual(currentStockRow(),['A new','6','kg']);
  oldA.request.reply.reject(Error('old A network failure'));
  await oldA.loaded;
  assert.deepEqual(statuses,[]);
  assert.deepEqual(currentStockRow(),['A new','6','kg']);

  const stillCurrent=await click('a');
  stillCurrent.request.reply.reject(Error('current A network failure'));
  await stillCurrent.loaded;
  assert.deepEqual(statuses,['current A network failure']);
  assert.deepEqual(requests.map(x=>[x.table,x.project_id]),Array.from('abaa',project=>['sbuild_inventory_balances',project]));
});
