import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareProjectCosts } from '../modules/project-cost-plan.js';

test('compares the plan and actual exactly to cents and preserves unknown costs', () => {
  assert.deepEqual(compareProjectCosts(12345, 19.99), { plannedCents: 12345, differenceCents: 10346 });
  assert.deepEqual(compareProjectCosts(0, 23.01), { plannedCents: 0, differenceCents: -2301 });
  assert.deepEqual(compareProjectCosts(500, null), { plannedCents: 500, differenceCents: null });
  assert.equal(compareProjectCosts(null, 0), null);
});
