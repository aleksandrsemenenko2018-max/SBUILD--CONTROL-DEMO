import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source=readFileSync(new URL('../modules/timekeeping-payroll.js',import.meta.url),'utf8');
const start=source.indexOf("        const button = document.createElement('button');");
const end=source.indexOf("        return [...values, button];",start);
const make=new Function('document','local','selected','sb','projectId','worker','start','payoutId','panel','load','message','plain',source.slice(start,end)+'\nreturn button;');

test('weekly payout action retains keyboard on refusal and advances only if still focused after acknowledgement',async()=>{
  async function scenario(result, move=false) {
    let click, finish, calls=0, refreshes=0, loads=0;
    const document={ activeElement:null, createElement:()=>button };
    const attrs=new Map();
    const button={ownerDocument:document,setAttribute:(k,v)=>attrs.set(k,v),removeAttribute:k=>attrs.delete(k),addEventListener:(type,handler)=>{assert.equal(type,'click');click=handler;}};
    const refresh={focus:opts=>{assert.equal(opts.preventScroll,true);refreshes++;document.activeElement=refresh;}};
    const elsewhere={};
    const message={};
    make(document,(node,key)=>{node.textContent=key;},()=>true,{rpc:()=>{calls++;return new Promise(resolve=>{finish=resolve;});}},'project',{worker_id:'worker'},'2026-12-14',/^ack$/,{open:true,querySelector:()=>refresh},async()=>{loads++;},message,(node,value)=>{node.textContent=value;});
    document.activeElement=button;
    const pending=click();
    await click();
    assert.equal(calls,1);
    const busyWhilePending=attrs.get('aria-disabled');
    if(move)document.activeElement=elsewhere;
    finish(result);
    await pending;
    return {refreshes,loads,active:document.activeElement===refresh?'refresh':document.activeElement===button?'original':'elsewhere',busy:attrs.has('aria-disabled'),message:message.textContent,busyWhilePending};
  }
  assert.deepEqual(await scenario({data:'ack'}),{refreshes:1,loads:1,active:'refresh',busy:false,message:'stored',busyWhilePending:'true'});
  assert.deepEqual(await scenario({data:'ack'},true),{refreshes:0,loads:1,active:'elsewhere',busy:false,message:'stored',busyWhilePending:'true'});
  assert.deepEqual(await scenario({error:{message:'refused',busyWhilePending:'true'}}),{refreshes:0,loads:0,active:'original',busy:false,message:'refused',busyWhilePending:'true'});
  assert.deepEqual(await scenario({data:null}),{refreshes:0,loads:0,active:'original',busy:true,message:'saveUnconfirmed',busyWhilePending:'true'});
});
