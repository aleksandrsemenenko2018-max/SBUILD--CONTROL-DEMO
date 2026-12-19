import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const app = readFileSync(new URL('../app.html', import.meta.url), 'utf8');
const start = app.indexOf('e("matRequestForm").onsubmit=async ev=>{');
const source = app.slice(start, app.indexOf('\nconst recordInventory=', start));

test('blank available material zone regains focus without modifying the draft or writing', async () => {
  const button = {};
  let active = button;
  const comments = [];
  const draft = {work:'Finish', material:'Mortar', unit:'kg', qty:'2'};
  const form = {draft, querySelector:()=>button, reset(){assert.fail('draft reset');}};
  const zone = {value:'', disabled:false, focus(){active=this;}};
  const project = {value:'p1'};
  const e = id => ({matRequestForm:form, matZone:zone, matProject:project})[id];
  const mount = displayedProject => new Function('e','user','authEpoch','profile','displayedProject','translateMaterialStatus','submitMaterialRequest',source)(
    e,{id:'worker'},1,{role:'worker'},displayedProject,value=>comments.push(value),()=>assert.fail('unexpected write'));
  const event = {currentTarget:form, preventDefault(){}};
  mount('p1');
  await form.onsubmit(event);
  assert.equal(active,zone);
  assert.deepEqual(form.draft,{work:'Finish', material:'Mortar', unit:'kg', qty:'2'});
  assert.deepEqual(comments,['chooseZone']);
  assert.equal(button.disabled,undefined);
  active = button;
  zone.disabled = true;
  await form.onsubmit(event);
  assert.equal(active,button);
  zone.disabled = false;
  mount('stale');
  await form.onsubmit(event);
  assert.equal(active,button);
  assert.deepEqual(comments,['chooseZone','chooseZone','chooseZone']);
});
