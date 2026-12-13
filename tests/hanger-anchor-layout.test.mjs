import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hangerAnchorLayout } from '../modules/hanger-anchor-layout.js';
import { calculateMaterial, materialRequestOptions } from '../modules/material-calculator.js';

const input = { width: 2400, length: 3600, leftOffset: 300, rightOffset: 300,
  startOffset: 200, endOffset: 400, maxRowGap: 600, maxHangerGap: 900, anchorsPerHanger: 2 };

test('places first and last points at the specified offsets without exceeding either project gap', () => {
  const plan = hangerAnchorLayout(input);
  assert.deepEqual(plan.hangerGrid, {
    rows: { start: 300, end: 2100, positions: 4, gap: 600 },
    perRow: { start: 200, end: 3200, positions: 5, gap: 750 },
    hangers: 20,
  });
  const longer = hangerAnchorLayout({ ...input, width: 2401 });
  assert.equal(longer.hangerGrid.rows.positions, 5);
  assert.equal(longer.hangerGrid.rows.gap, 450.25);
  assert.equal(longer.hangerGrid.perRow.gap, 750);
  assert.equal(longer.items[1].quantity, 50);
});

test('rounds spare hangers to whole units and provides enough anchors for each', () => {
  const uiFields = Object.fromEntries(Object.entries({ ...input, reserve: 11 }).map(
    ([key, value]) => [key, String(value)]));
  const result = calculateMaterial('hangerAnchors', uiFields);
  assert.deepEqual(materialRequestOptions('hangerAnchors', result), [
    { id: 'profile-0', material: 'Підвіс', unit: 'шт.', quantity: 23 },
    { id: 'profile-1', material: 'Анкер для підвісу', unit: 'шт.', quantity: 46 },
  ]);
});

test('coincident end points produce one item and reversed or invalid dimensions are rejected', () => {
  const single = hangerAnchorLayout({ ...input, width: 600, length: 600 });
  assert.equal(single.hangerGrid.hangers, 1);
  assert.deepEqual(single.hangerGrid.rows, { start: 300, end: 300, positions: 1, gap: 0 });
  assert.throws(() => hangerAnchorLayout({ ...input, width: 599 }), /відступів/);
  assert.throws(() => hangerAnchorLayout({ ...input, startOffset: -1 }), /міліметрах/);
  assert.throws(() => hangerAnchorLayout({ ...input, maxHangerGap: 0 }), /міліметрах/);
  assert.throws(() => hangerAnchorLayout({ ...input, anchorsPerHanger: 1.5 }), /цілу кількість/);
});
