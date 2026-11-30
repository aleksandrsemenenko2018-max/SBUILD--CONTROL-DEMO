import test from 'node:test';
import assert from 'node:assert/strict';
import {tradeChecklists,checklistForTrade} from '../modules/quality-trade-checklists.js';
for (const trade of Object.keys(tradeChecklists)) {
 test('required checklist: '+trade,()=>{
 const items=checklistForTrade(trade);
 assert.ok(items.length>=3);
 assert.equal(new Set(items.map(x=>x.id)).size,items.length);
 assert.ok(items.every(x=>x.required&&x.label));
 assert.deepEqual(checklistForTrade(trade),items);
 });
}
test('unknown trade rejected',()=>assert.throws(()=>checklistForTrade('toString'),RangeError));
