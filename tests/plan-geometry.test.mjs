import test from 'node:test';
import assert from 'node:assert/strict';
import {footprint,checkCalibration} from '../modules/plan-geometry.js';
import {validMeasurement,matchesPage} from '../modules/estimate-measurement.js';

const box = (x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h]];
const area = points=>({type:'area',points});
const hole = points=>({type:'hole',points});
const a = box(0,0,10,10);
const b = box(10,0,5,5);
const cut = box(2,2,3,2);
const check = {points:[[0,0],[0,5]],metres:2.5};
const scale = {points:[[0,0],[10,0]],metres:5,scanCheck:check};

test('net area handles concavity, multiple holes and shared edges without double counting',()=>{
  const l = [[0,0],[6,0],[6,2],[2,2],[2,6],[0,6]];
  assert.equal(footprint(l,[hole(box(1,1,0.5,3)),area(box(6,0,1,1))]).area,19.5);
  assert.equal(footprint(a,[hole(cut),area(b),hole(box(11,1,2,2))]).area,115);
  for(const ring of [a.toReversed(),box(1,1,2,2),box(8,0,5,10),box(-2,3,20,2)])
    assert.equal(footprint(a,[area(ring)]).error,'overlap');
  for(const ring of [box(1,1,4,4),box(7,7,1,1),box(0,1,1,1)])
    assert.equal(footprint(l,[hole(ring)]).error,'outside');
  assert.equal(footprint(a,[hole(cut),hole(cut.toReversed())]).error,'holes');
  assert.equal(footprint(a,[hole(cut),hole(box(2.1,2.1,1,1))]).error,'holes');
  assert.equal(footprint(a,[hole([[2,2],[4,4],[2,4],[4,2]])]).error,'shape');
});

test('scan calibration requires a separate direction and consistent known lengths',()=>{
  assert.equal(checkCalibration(scale,scale),'angle');
  assert.equal(checkCalibration(scale,{...check,metres:0}),'length');
  assert.equal(checkCalibration(scale,{...check,metres:2.6}),'scale');
  assert.equal(checkCalibration(scale,check),null);
});

test('persisted scan validation covers the second reference and every additional ring',()=>{
  const row={page:1,quantity:29.75,label:'Local',kind:'work',unit:'м²'};
  const mark={schema:1,pdfSha256:'a'.repeat(64),page:1,id:'M1.1',verified:true,review:row,
    unit:'м²',depthMetres:null,scale,points:a,rings:[hole(cut),area(b)]};
  assert.ok(validMeasurement(mark,row));
  assert.equal(validMeasurement({...mark,rings:[area(a)]},row),false);
  assert.equal(validMeasurement({...mark,scale:{...scale,scanCheck:scale}},row),false);
  const view = {width:15,height:10,convertToViewportPoint:(x,y)=>[x,y]};
  assert.ok(matchesPage(mark,mark.pdfSha256,1,view));
  assert.equal(matchesPage(mark,mark.pdfSha256,1,{...view,width:14}),false);
  const tooFar={...mark,scale:{...scale,scanCheck:{...check,points:[[0,8],[0,13]]}}};
  assert.equal(matchesPage(tooFar,mark.pdfSha256,1,view),false);
});
