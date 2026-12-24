import { deflateSync } from 'node:zlib';
import { createHash } from 'node:crypto';

const width=96,height=64;
function chunk(type,data) {
  const payload=Buffer.concat([Buffer.from(type),data]);
  let crc=0xffffffff;
  for(const byte of payload){
    crc^=byte;
    for(let i=0;i<8;i++) crc=(crc>>>1)^((crc&1)?0xedb88320:0);
  }
  const length=Buffer.alloc(4),checksum=Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  checksum.writeUInt32BE((crc^0xffffffff)>>>0);
  return Buffer.concat([length,payload,checksum]);
}
function makePng(pixels) {
  const header=Buffer.alloc(13);
  header.writeUInt32BE(width);header.writeUInt32BE(height,4);
  header[8]=8;
  const rows=Buffer.alloc((width+1)*height);
  for(let y=0;y<height;y++) Buffer.from(pixels.subarray(y*width,(y+1)*width)).copy(rows,y*(width+1)+1);
  // Stored deflate avoids encoder-dependent compression choices.
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),
    chunk('IDAT',deflateSync(rows,{level:0})),chunk('IEND',Buffer.alloc(0))]);
}
function chart(x0,y0) {
  const pixels=new Uint8Array(width*height).fill(220);
  for(let y=0;y<24;y++) for(let x=0;x<24;x++){
    const sx=x+x0,sy=y+y0;
    if(sx<0||sx>=width||sy<0||sy>=height)continue;
    pixels[sy*width+sx]=x<2||x>=22||y<2||y>=22||((x>>1)+(y>>1))%2 ? 24 : 246;
  }
  return pixels;
}
function blur(frame) {
  return frame.map((_,index)=>{
    const x=index%width,y=Math.floor(index/width);
    let sum=0,count=0;
    for(let sy=Math.max(0,y-6);sy<=Math.min(height-1,y+6);sy++)
      for(let sx=Math.max(0,x-6);sx<=Math.min(width-1,x+6);sx++){
        sum+=frame[sy*width+sx];count++;
      }
    return Math.round(sum/count);
  });
}
export function syntheticPhotoQualityBenchmark() {
  const center=chart(36,20);
  return [
    ['clear','Complete legible marker at center','legible',center],
    ['shifted','Complete legible marker away from center','legible',chart(12,31)],
    ['blur','Blurred marker: 13 by 13 box filter','retake-blur',blur(center)],
    ['dark','Underexposed marker: luminance scaled to 1/32','retake-underexposed',center.map(x=>Math.floor(x/32))],
    ['crop','Marker truncated at frame boundary','retake-crop',chart(-9,20)],
  ].map(([id,description,expectedHumanCategory,pixels])=>{
    const png=makePng(pixels);
    return {png,metadata:{id,description,expectedHumanCategory,width,height,mime:'image/png',
      sha256:createHash('sha256').update(png).digest('hex'),syntheticOnly:true,technicalApproval:false}};
  });
}
