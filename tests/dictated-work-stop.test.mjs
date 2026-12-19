import assert from 'node:assert/strict';
import { test } from 'node:test';
import { translateAppText } from '../modules/app-language.js';
import { mountDictatedWorkPreview } from '../modules/dictated-work-ui.js';

test('a local dictation stop failure reports interruption and leaves text available for retry', async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'SpeechRecognition');
  let recognition;
  class FakeRecognition {
    static async available(args) {
      assert.deepEqual(args,{langs:['uk-UA'],processLocally:true});
      return 'available';
    }
    processLocally = false;
    aborts = 0;
    start() { assert.equal(this.processLocally,true); recognition = this; }
    stop() { throw Error('local stop failed'); }
    abort() { this.aborts++; this.onend?.(); }
  }
  Object.defineProperty(globalThis,'SpeechRecognition',{value:FakeRecognition, configurable:true});
  try {
    const nodes = new Map();
    const doc = { documentElement: {}, querySelectorAll: () => [], addEventListener() {} };
    const panel = {
      ownerDocument: doc, addEventListener() {},
      querySelector(key) {
        if (!nodes.has(key)) nodes.set(key,{
          value:'', attrs:new Map(), replaceChildren() {},
          setAttribute(name,value) { this.attrs.set(name,value); },
          getAttribute(name) { return this.attrs.get(name) ?? null; },
          removeAttribute(name) { this.attrs.delete(name); },
        });
        return nodes.get(key);
      },
    };
    const get = name => panel.querySelector('[data-' + name + ']');
    const scope = {actor:'worker-qa',projectId:'project-qa'};
    const { sync } = mountDictatedWorkPreview({panel,getScope:()=>scope,onApply:()=>assert.fail('Unexpected apply')});
    sync();
    get('transcript').value = 'Наявний текст';
    await get('start-local').onclick();
    const first = recognition;
    assert.equal(get('dictated-status').textContent,translateAppText('uk','dictatedWork.recording'));
    get('stop-local').onclick();
    assert.equal(get('dictated-status').textContent,translateAppText('uk','dictatedWork.interrupted'));
    assert.equal(first.aborts,1);
    assert.equal(get('transcript').value,'Наявний текст');
    assert.equal(get('stop-local').hidden,true);
    assert.equal(get('start-local').disabled,false);
    assert.equal(get('parse').disabled,false);
    await get('start-local').onclick();
    assert.notEqual(recognition,first);
    recognition.onerror();
  } finally {
    if (original) Object.defineProperty(globalThis,'SpeechRecognition',original);
    else delete globalThis.SpeechRecognition;
  }
});

test('closing the report dictation fold cancels a deferred local probe without losing text', async()=>{
  const original=Object.getOwnPropertyDescriptor(globalThis,'SpeechRecognition');
  let release, recognition, starts=0;
  class FakeRecognition {
    static available(){return new Promise(resolve=>{release=resolve;});}
    processLocally=false;
    start(){starts++;recognition=this;}
    abort(){this.onend?.();}
  }
  Object.defineProperty(globalThis,'SpeechRecognition',{value:FakeRecognition,configurable:true});
  try{
    const fold={open:true,addEventListener(_event,fn){this.toggle=fn;}};
    const nodes=new Map(),doc={documentElement:{},querySelectorAll:()=>[],addEventListener(){}};
    const panel={ownerDocument:doc,closest:()=>fold,addEventListener(){},querySelector(key){
      if(!nodes.has(key))nodes.set(key,{
        value:'',attrs:new Map(),replaceChildren(){},
        setAttribute(name,value){this.attrs.set(name,value);},
        getAttribute(name){return this.attrs.get(name)??null;},
        removeAttribute(name){this.attrs.delete(name);}
      });
      return nodes.get(key);
    }};
    const get=name=>panel.querySelector('[data-'+name+']');
    const {sync}=mountDictatedWorkPreview({panel,getScope:()=>({actor:'worker-qa',projectId:'p'}),onApply(){}});
    sync();
    get('transcript').value='Попередній текст';
    const old=get('start-local').onclick();
    fold.open=false;fold.toggle?.();
    release('available');await old;
    assert.equal(starts,0);
    assert.equal(get('transcript').value,'Попередній текст');
    assert.equal(get('start-local').disabled,false);
    fold.open=true;fold.toggle?.();
    const fresh=get('start-local').onclick();
    release('available');await fresh;
    assert.equal(starts,1);
    fold.open=false;fold.toggle?.();
    const result=[{transcript:'Застарілий текст'}];result.isFinal=true;
    recognition.onresult({resultIndex:0,results:[result]});
    assert.equal(get('transcript').value,'Попередній текст');
    assert.equal(get('start-local').disabled,false);
  }finally{
    if(original)Object.defineProperty(globalThis,'SpeechRecognition',original);
    else delete globalThis.SpeechRecognition;
  }
});
