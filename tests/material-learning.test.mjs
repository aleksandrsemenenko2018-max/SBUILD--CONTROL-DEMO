import assert from 'node:assert/strict';
import { test } from 'node:test';
import { materialReference } from '../modules/material-reference.js';
import { searchMaterialReference, reviewMaterialLesson } from '../modules/material-learning.js';

test('finds verified materials by name, split or joined code and topic', () => {
  assert.deepEqual(searchMaterialReference('cERESIT CL51').map(row => row.id), ['cl51']);
  assert.deepEqual(searchMaterialReference('верифікована неіснуюча картка'), []);
  assert.ok(searchMaterialReference('гідроізоляція').some(row => row.id === 'cl51'));
  assert.ok(searchMaterialReference('шви стелі').some(row => row.id === 'uniflott'));
  assert.equal(searchMaterialReference('   ').length, materialReference.length);
});

test('checks an applicability answer and cites the catalog manufacturer document', () => {
  const result = reviewMaterialLesson('cl51-use', 'wet-room');
  assert.equal(result.correct, true);
  assert.equal(result.state, 'documented');
  assert.match(result.text, /крім басейнів/);
  assert.equal(result.source, materialReference.find(row => row.id === 'cl51').technicalSheet);
  assert.equal(reviewMaterialLesson('cl51-use', 'pool').correct, false);
  assert.equal(reviewMaterialLesson('cl51-use', 'other'), null);
  assert.equal(reviewMaterialLesson('unknown-lesson', 'wet-room'), null);
});

test('cites documented compatibility and preserves unknown compatibility', () => {
  const documented = reviewMaterialLesson('documented-pair', 'tape');
  assert.equal(documented.correct, true);
  assert.equal(documented.state, 'documented');
  assert.equal(documented.source, materialReference.find(row => row.id === 'cl152').source);
  const unknown = reviewMaterialLesson('unknown-pair', 'verify');
  assert.equal(unknown.correct, true);
  assert.equal(unknown.state, 'unknown');
  assert.match(unknown.text, /підтвердження в довіднику немає/);
  assert.equal(unknown.source, undefined);
});
