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
