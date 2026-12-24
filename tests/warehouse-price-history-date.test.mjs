import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mountWarehousePriceHistory } from '../modules/warehouse-price-history.js';

test('price history shows the local Kyiv day across UTC midnight boundaries', async () => {
  class Element {
    children = []; textContent = ''; disabled = false;
    append(...nodes) {this.children.push(...nodes);}
    replaceChildren() {this.children=[];}
    setAttribute() {}
  }
  const project='synthetic-project';
  const root=new Element();
  root.ownerDocument={createElement:()=>new Element()};
  const fixtures=[
    ['2026-12-12T22:10:00Z','2026-12-13'],
    ['2026-07-12T21:10:00Z','2026-07-13'],
    ['2026-07-12T20:59:00Z','2026-07-12'],
  ];
  const sb={async rpc(){return {data:fixtures.map(([created_at])=>({
    project_id:project,created_at,material_name:'Синтетична суміш',quantity:2,unit:'кг',purchase_price:24.35,customer_price:39.10,
  }))};}};
  const controller=mountWarehousePriceHistory(sb,root,()=>({actor:'synthetic-owner',project}));
  controller.refresh();
  await new Promise(resolve=>setImmediate(resolve));
  const [,list]=root.children;
  assert.deepEqual(list.children.map(row=>row.textContent.split(' · ')[0]),fixtures.map(([,expected])=>expected));
  assert.match(list.children[0].textContent,/24,35 · .*39,10/);
});
