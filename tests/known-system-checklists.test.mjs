import assert from 'node:assert/strict';
import { test } from 'node:test';
import { composeKnownChecklist, knownChecklistSystems } from '../modules/known-system-checklists.js';

test('checklist adds only steps from the selected official system, with no inferred system',()=>{
 const base=['Контроль проєкту'];
 const systems=knownChecklistSystems('drywall');
 assert.equal(systems.length,1);
 assert.equal(new URL(systems[0].source).hostname,'knauf.com');
 const items=composeKnownChecklist('drywall','w112',base);
 assert.ok(items[0].text.startsWith('W112:'));
 assert.ok(items.every(item=>item.text!==base[0]));
 assert.ok(items.every(item=>item.done===false));
 assert.deepEqual(composeKnownChecklist('drywall','',base),[{text:base[0],done:false}]);
 assert.throws(()=>composeKnownChecklist('plumbing','w112',base));
 assert.throws(()=>composeKnownChecklist('drywall','unknown',base));
});
