import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mountChecklistThickness } from '../modules/checklist-thickness.js';

test('an interrupted thickness measurement survives a step change without being resent', async () => {
  class Node {
    constructor(tag) { this.tag=tag; this.value=''; this.children=[]; this.events={}; }
    append(...nodes) { this.children.push(...nodes); }
    add(node) { this.children.push(node); if(this.children.length===1)this.value=node.value; }
    replaceChildren(...nodes) { this.children=nodes; }
    addEventListener(type,handler) { this.events[type]=handler; }
    setAttribute() {}
    querySelector(tag) {
      for(const child of this.children) {
        if(child.tag===tag)return child;
        const descendant=child.querySelector(tag);
        if(descendant)return descendant;
      }
      return null;
    }
    get valueAsNumber() { return Number(this.value); }
  }
  const original=globalThis.Option;
  globalThis.Option=class extends Node { constructor(text,value) { super('option'); this.value=value; } };
  try {
    const container=new Node('main');
    container.ownerDocument={createElement:tag=>new Node(tag)};
    const replies=[];
    const calls=[];
    const db={
      from(table) { return {select(){return this;},eq(){return this;},order(){return this;},limit(){return this;},
        async maybeSingle(){return {data:table.endsWith('_rules')?{min_mm:10,max_mm:18,project_reference:'Synthetic'}:null};}}; },
      rpc(name,args) {
        calls.push({name,args});
        const reply=Promise.withResolvers();replies.push(reply);return reply.promise;
      },
    };
    mountChecklistThickness(db,container,{checklist:{id:'synthetic'},items:[{text:'Step A'},{text:'Step B'}],
      canEdit:true,canManage:false,isCurrent:()=>true});
    const panel=container.children[0], step=panel.querySelector('select');
    async function renderedForm() {
      for(let i=0;i<10;i++){const form=panel.querySelector('form');if(form)return form;await Promise.resolve();}
      assert.fail('Measurement form did not render');
    }
    panel.open=true;panel.events.toggle();
    const form=await renderedForm(), input=form.querySelector('input');
    input.value='12.5';
    input.events.input?.();
    const pending=form.onsubmit({preventDefault(){}});
    step.value='2';step.events.change();
    assert.equal((await renderedForm()).querySelector('input').value,'');
    step.value='1';step.events.change();
    const restored=(await renderedForm()).querySelector('input');
    replies[0].reject(Error('synthetic network interruption'));
    await pending;
    assert.equal(restored.value,'12.5');
    assert.deepEqual(calls,[{name:'sbuild_record_checklist_thickness',
      args:{p_checklist_id:'synthetic',p_step_number:1,p_measured_mm:12.5}}]);

    restored.value='13';restored.events.input?.();
    const next=(await renderedForm()).onsubmit({preventDefault(){}});
    restored.value='14';restored.events.input?.();
    replies[1].resolve({data:true});
    await next;
    const following=await renderedForm();
    assert.equal(following.querySelector('input').value,'14');
    const latest=following.onsubmit({preventDefault(){}});
    replies[2].resolve({data:true});
    await latest;
    assert.equal((await renderedForm()).querySelector('input').value,'');
    async function startMeasurement(value) {
      const row=await renderedForm();
      const field=row.querySelector('input');
      field.value=value;field.events.input?.();
      return {request:row.onsubmit({preventDefault(){}})};
    }
    async function selectStep(number) {
      step.value=number;step.events.change();
      return (await renderedForm()).querySelector('input');
    }
    const older=await startMeasurement('15');
    await selectStep('2');
    const sameStep=await selectStep('1');
    assert.equal(sameStep.value,'15');
    replies[3].resolve({data:true});
    await older.request;
    assert.equal(sameStep.value,'');

    const reentered=await startMeasurement('16');
    await selectStep('2');
    const newerSameText=await selectStep('1');
    newerSameText.value='16';newerSameText.events.input?.();
    replies[4].resolve({data:true});
    await reentered.request;
    assert.equal(newerSameText.value,'16');

    const fromA=await startMeasurement('17');
    const differentStep=await selectStep('2');
    differentStep.value='18';differentStep.events.input?.();
    replies[5].resolve({data:true});
    await fromA.request;
    assert.equal(differentStep.value,'18');
    assert.equal((await renderedForm()).querySelector('input'),differentStep);
    assert.deepEqual(calls.map(item=>item.args.p_measured_mm),[12.5,13,14,15,16,17]);
  } finally {
    if(original===undefined)delete globalThis.Option;
    else globalThis.Option=original;
  }
});
