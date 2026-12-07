import assert from 'node:assert/strict';
import test from 'node:test';
import { createChecklist, isComplete, nextStep, templates } from '../modules/quality-templates.js';

test('each existing trade produces a detailed checklist that requires explicit completion', () => {
  for (const specialty of Object.keys(templates)) {
    const checklist = createChecklist(specialty);
    assert.ok(checklist.length >= 5);
    assert.equal(new Set(checklist.map(item => item.label)).size, checklist.length);
    assert.equal(nextStep(checklist), checklist[0]);
    assert.equal(isComplete(checklist), false);
    assert.equal(isComplete(checklist.map(item => ({ ...item, completed: true }))), true);
  }
});

test('floor and facade checklists cover distinct installation and inspection stages', () => {
  const floor = createChecklist('flooring').map(item => item.label).join(' ');
  const facade = createChecklist('facade').map(item => item.label).join(' ');
  assert.match(floor, /вологість основи.*деформаційні й крайові шви.*товщину стяжки.*переходи між приміщеннями/);
  assert.match(facade, /фасадної основи.*утеплювача.*приховані кріплення.*армування кутів.*відведення води/);
  assert.doesNotMatch(floor, /фасад/);
  assert.doesNotMatch(facade, /стяжки/);
});
