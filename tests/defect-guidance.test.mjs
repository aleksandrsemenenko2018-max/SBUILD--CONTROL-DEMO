import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guidanceForDefect } from '../modules/defect-guidance.js';

test('task-specific defect guidance never infers a repair for unverified materials or a different system', () => {
  const dry=guidanceForDefect('cl51-uncured'), joint=guidanceForDefect('cl152-open-joint'), wall=guidanceForDefect('w112-uncertain-joints');
  assert.match(dry.action,/Не наносьте наступний шар/u);
  assert.match(joint.action,/між шарами/u);
  assert.match(wall.action,/після перевірки/u);
  assert.equal(new URL(dry.source).hostname,'www.ceresit.ua');
  assert.equal(new URL(wall.source).hostname,'knauf.com');
  assert.equal(guidanceForDefect('w111-uncertain-joints'),null);
  assert.equal(guidanceForDefect('constructor'),null);
  assert.ok(Object.isFrozen(joint));
});
