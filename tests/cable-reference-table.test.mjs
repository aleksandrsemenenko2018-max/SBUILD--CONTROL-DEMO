import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cableReferenceCurrent, cableReferenceSource } from '../modules/cable-reference-table.js';

test('reference G20 slice is returned for exact copper-PVC installation conditions only',()=>{
 const inputs={area:2.5,method:'A2',copper:true,insulation:'PVC',loaded:3,ambient:30,grouped:false};
 assert.equal(cableReferenceCurrent(inputs),17.5);
 assert.equal(cableReferenceCurrent({...inputs,method:'B2'}),20);
 assert.equal(cableReferenceCurrent({...inputs,method:'C'}),24);
 for(const flags of [{grouped:true},{grouped:undefined},{loaded:2},{ambient:35},{method:'D2'},{copper:false},{insulation:'XLPE'},{area:3.5},{area:'2.5'}])
   assert.equal(cableReferenceCurrent({...inputs,...flags}),null);
 assert.equal(new URL(cableReferenceSource).hostname,'www.electrical-installation.org');
});
