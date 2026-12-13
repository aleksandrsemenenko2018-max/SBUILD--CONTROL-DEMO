import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assessCableProjectLoad } from '../modules/cable-project-load.js';
import { calculateMaterial } from '../modules/material-calculator.js';

const project = {
  voltage: 230, current: 16, maxDropPercent: 4,
  candidates: '4; 25; 0,46\n1,5; 14; 0,5\n2,5; 20; 0,76',
};

test('chooses the smallest section that meets current and drop with the supplied loop resistance', () => {
  const { selected, voltageDropLimit, rows } = assessCableProjectLoad(project);
  assert.equal(selected, 4);
  assert.ok(Math.abs(voltageDropLimit - 9.2) < 1e-10);
  assert.deepEqual(rows.map(row => [row.section, row.meetsCurrent, row.meetsDrop]), [
    [1.5, false, true], [2.5, true, false], [4, true, true],
  ]);
  assert.equal(rows[0].maximumCurrent, 14);
  assert.equal(rows[2].maximumCurrent, 20);
  assert.ok(Math.abs(rows[2].dropAtDemand - 7.36) < 1e-10);
  assert.equal(rows[2].loadPowerAtLimit, 4416);
});

test('shows no match when every option exceeds one of the project limits', () => {
  assert.equal(assessCableProjectLoad({ ...project, current: 21 }).selected, null);
  assert.equal(assessCableProjectLoad({
    voltage: 100, current: 5, maxDropPercent: 5, candidates: '1.5; 5; 1',
  }).selected, 1.5);
});

test('validates cable inputs and uses the existing calculator entry point', () => {
  assert.equal(calculateMaterial('cableProjectLoad', {
    voltage: '230', current: '16', maxDropPercent: '4', candidates: project.candidates,
  }).cableAssessment.selected, 4);
  for (const candidates of ['2.5; 20; 0', '2.5; 20', '2.5; 20; 0.7\n2,5; 25; 0.5']) {
    assert.throws(() => assessCableProjectLoad({ ...project, candidates }), /повний опір/);
  }
  assert.throws(() => assessCableProjectLoad({ ...project, maxDropPercent: 100 }), /100%/);
});
