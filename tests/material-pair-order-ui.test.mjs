import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkMaterialPair } from '../modules/material-reference.js';

test('pair lookup never presents selected order as the manufacturer sequence', () => {
  const app = readFileSync(new URL('../app.html', import.meta.url), 'utf8');
  const controls = app.match(/<div class="grid" data-reference-pair>(.*?)<\/div>/u)?.[1] ?? '';
  assert.match(controls, /<label>Матеріал 1<select aria-describedby="materialPairOrderHint">/u);
  assert.match(controls, /<label>Матеріал 2<select aria-describedby="materialPairOrderHint">/u);
  assert.match(app, /<p id="materialPairOrderHint">Порядок вибору матеріалів не визначає порядок нанесення[.]/u);
  const forward = checkMaterialPair('ct17', 'cl51');
  const reverse = checkMaterialPair('cl51', 'ct17');
  assert.deepEqual(reverse, forward);
  assert.equal(reverse.state, 'documented');
  assert.match(reverse.text, /CT 17 для підготовки основи перед нанесенням CL 51/u);
  assert.match(reverse.source, /ceresit-cl-51/u);
});
