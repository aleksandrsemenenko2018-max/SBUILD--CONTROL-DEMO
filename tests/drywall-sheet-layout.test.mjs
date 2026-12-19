import assert from 'node:assert/strict';
import { test } from 'node:test';
import { drywallSheetLayout } from '../modules/drywall-sheet-layout.js';
import { calculateMaterial, materialRequestOptions } from '../modules/material-calculator.js';

const input = { wallWidth: 3600, wallHeight: 2500, sheetWidth: 1200, sheetLength: 2500, layers: 2,
  rowStagger: 600, layerStagger: 1200, crossStagger: 600 };

function verifyPattern(plan, run, spread) {
  for (const [index, layer] of plan.layers.entries()) {
    assert.equal(layer.reduce((sum, strip) => sum + strip.size, 0), spread);
    for (const [row, strip] of layer.entries()) {
      if (row) {
        const previous = layer[row - 1];
        assert.equal(previous.start + previous.size, strip.start);
        assert.ok(!strip.joints.some(joint => previous.joints.includes(joint)));
      }
      const vertices = [0, ...strip.joints, run];
      assert.ok(vertices.slice(1).every((point, pos) => point > vertices[pos] && point - vertices[pos] <= input.sheetLength));
      if (index === 0) continue;
      const previous = plan.layers[index - 1];
      if (row) assert.ok(!previous.some(other => other.start === strip.start));
      for (const other of previous) {
        if (other.start < strip.start + strip.size && strip.start < other.start + other.size) {
          assert.ok(!strip.joints.some(joint => other.joints.includes(joint)));
        }
      }
    }
  }
}

test('vertical layout packs two layers into six boards and offsets joints on both axes', () => {
  const plan = drywallSheetLayout({ ...input, direction: 'vertical', reserve: 10 });
  assert.equal(plan.sheets, 6);
  assert.equal(plan.sheetsWithReserve, 7);
  assert.equal(plan.pieces, 12);
  assert.deepEqual(plan.layers[0].map(strip => strip.joints), [[], [600], []]);
  assert.deepEqual(plan.layers[1].map(strip => [strip.start, ...strip.joints]), [
    [0, 1200], [600, 1800], [1800, 1200], [3000, 1800],
  ]);
  verifyPattern(plan, input.wallHeight, input.wallWidth);
});

test('horizontal layout uses seven boards and procurement transfers whole sheets', () => {
  const result = calculateMaterial('drywallHorizontal', { ...input, reserve: 10 });
  assert.equal(result.layout.pieces, 13);
  assert.equal(result.layout.sheets, 7);
  assert.deepEqual(result.layout.layers[0].map(strip => strip.joints), [[2500], [600, 3100], [2500]]);
  assert.equal(result.quantity, 8);
  assert.deepEqual(materialRequestOptions('drywallHorizontal', result), [
    { id: 'measured', material: 'Лист гіпсокартону', unit: 'шт.', quantity: 8 },
  ]);
  verifyPattern(result.layout, input.wallWidth, input.wallHeight);
});

test('validates millimetres, layer count, and matching joint offsets', () => {
  const calculate = current => drywallSheetLayout({ ...input, direction: 'vertical', ...current });
  assert.throws(() => calculate({ wallHeight: 2.5 }), /міліметрах/);
  assert.throws(() => calculate({ layers: 1.5 }), /шарів/);
  assert.throws(() => calculate({ rowStagger: 2500 }), /сусідніх смуг/);
  for (const layerStagger of [0, 600, 1900]) {
    assert.throws(() => calculate({ layerStagger }), /не збігаються/);
  }
  assert.throws(() => calculate({ crossStagger: 1200 }), /не збігаються/);
  assert.equal(calculate({ layers: 1, layerStagger: 0, crossStagger: 0 }).sheets, 3);
});
