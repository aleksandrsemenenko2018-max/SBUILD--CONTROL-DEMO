import assert from 'node:assert/strict';
import test from 'node:test';
import { inflateSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { syntheticPhotoQualityBenchmark } from '../scripts/synthetic-photo-quality-benchmark.mjs';

test('synthetic photo benchmark generates distinct deterministic grayscale PNGs, not approvals',()=>{
  const first=syntheticPhotoQualityBenchmark(), second=syntheticPhotoQualityBenchmark();
  assert.deepEqual(first,second);
  assert.deepEqual(first.map(x=>x.metadata.expectedHumanCategory),
    ['legible','legible','retake-blur','retake-underexposed','retake-crop']);
  const pixels=first.map(({png,metadata})=>{
    assert.equal(metadata.syntheticOnly,true);
    assert.equal(metadata.technicalApproval,false);
    assert.equal(metadata.sha256,createHash('sha256').update(png).digest('hex'));
    assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    assert.equal(png.readUInt32BE(16),metadata.width);
    assert.equal(png.readUInt32BE(20),metadata.height);
    const rowBytes=metadata.width+1;
    const raw=inflateSync(png.subarray(41,41+png.readUInt32BE(33)));
    assert.equal(raw.length,rowBytes*metadata.height);
    for(let y=0;y<metadata.height;y++) assert.equal(raw[y*rowBytes],0);
    return (x,y)=>raw[y*rowBytes+x+1];
  });
  assert.equal(new Set(first.map(x=>x.metadata.sha256)).size,5);
  assert.equal(pixels[0](36,20),24);
  assert.equal(pixels[1](12,31),24);
  assert.equal(pixels[1](36,20),220);
  assert.ok(Math.abs(pixels[2](46,30)-pixels[2](48,30))<30);
  assert.ok(pixels[3](0,0)<10);
  assert.notEqual(pixels[4](0,20),220);
});
