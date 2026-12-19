import assert from 'node:assert/strict';
import test from 'node:test';
import {mountEstimateFixedWorkerRate} from '../modules/estimate-fixed-worker-rate.js';

test('a confirmed immutable rate offers use rather than a second owner save', async () => {
  const doc={createElement:tag=>node(tag)};
  function node(tag) {
    return {tag,ownerDocument:doc,textContent:'',children:[],open:false,setAttribute(){},
      append(...children){this.children.push(...children);},replaceChildren(){this.children=[];}};
  }
  const host=node('article'),read=[];
  const context={actor:'owner',role:'owner',project:'p',item:'already-fixed'};
  const controller=mountEstimateFixedWorkerRate({
    async rpc(name,scope,options){
      read.push([name,scope,options]);
      if(scope.p_estimate_item_id==='unavailable') return {data:null,error:new Error('Synthetic unavailable')};
      return {data:scope.p_estimate_item_id==='already-fixed'?'125.50':null};
    }
  },host,()=>context,()=>{});
  const panel=host.children[0],content=panel.children[2];
  const settle=()=>new Promise(resolve=>setImmediate(resolve));
  panel.open=true;
  panel.ontoggle();
  await settle();
  assert.match(content.children[0].textContent,/Чинна розцінка/u);
  const actions=()=>content.children.filter(item=>item.tag==='button').map(item=>item.textContent);
  assert.deepEqual(actions(),['Використати розцінку у звіті']);
  assert.equal(content.children.some(item=>item.tag==='label'),false);

  context.item='not-fixed';
  controller.sync();
  await settle();
  assert.deepEqual(actions(),['Зберегти фіксовану розцінку']);
  assert.equal(content.children.filter(item=>item.tag==='label').length,2);
  context.item='unavailable';
  controller.sync();
  await settle();
  assert.deepEqual(actions(),[]);
  assert.match(panel.children[1].textContent,/Не вдалося завантажити/u);
  assert.deepEqual(read.map(([name,args,options])=>[name,args.p_estimate_item_id,options.get]),[
    ['sbuild_get_estimate_fixed_worker_rate','already-fixed',true],
    ['sbuild_get_estimate_fixed_worker_rate','not-fixed',true],
    ['sbuild_get_estimate_fixed_worker_rate','unavailable',true]
  ]);
});
