import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkStagingPlan, validateStagingPlan } from '../scripts/check-staging-plan.mjs';

const base = 'migrations/base.sql';
const module = 'staged/module.sql';
const activation = 'staged/schedule.sql';

function fixture() {
  return {
    plan: {
      version: 1,
      baseline: { available: false, requiredFamilies: ['Source tables and access policies'] },
      schema: [{ file: base, after: [] }, { file: module, after: [base] }],
      activation: [{ file: activation, after: [module] }],
    },
    sources: new Map([
      [base, 'create table synthetic(id int);'],
      [module, 'alter table synthetic add column note text;'],
      [activation, "select cron.schedule('job', '0 6 * * 1', 'select 1');"],
    ]),
  };
}

test('the real repo includes all SQL files with activation held apart', async () => {
  const result = await checkStagingPlan();
  assert.ok(result.schemaFiles >= 5);
  assert.ok(result.manualActivations >= 2);
  assert.equal(result.baselineAvailable, false);
});

test('reports dependencies that are missing, cyclic or ordered too late', () => {
  const { plan, sources } = fixture();
  plan.schema.reverse();
  assert.throws(() => validateStagingPlan(plan, sources), /out-of-order dependency/);
  plan.schema.reverse();
  plan.schema[0].after = [module];
  assert.throws(() => validateStagingPlan(plan, sources), /out-of-order dependency/);
});

test('rejects silently omitted migrations, duplicate paths and absent source text', () => {
  const { plan, sources } = fixture();
  sources.set('staged/extra.sql', 'select 1;');
  assert.throws(() => validateStagingPlan(plan, sources), /SQL absent from staging plan/);
  plan.schema.push(plan.schema[1]);
  assert.throws(() => validateStagingPlan(plan, sources), /Duplicate SQL path/);
  plan.schema.pop();
  sources.delete(module);
  assert.throws(() => validateStagingPlan(plan, sources), /Unknown or unsafe SQL path/);
});

test('rejects path traversal even when a caller supplies matching source text', () => {
  const { plan, sources } = fixture();
  plan.schema[0].file = 'staged/../outside.sql';
  sources.set(plan.schema[0].file, 'select 1;');
  assert.throws(() => validateStagingPlan(plan, sources), /unsafe SQL path/);
});

test('rejects moving scheduler setup or outbound requests into the schema plan', () => {
  const { plan, sources } = fixture();
  sources.set(module, "select cron . schedule_in_database('x','1 second','select 1','postgres');");
  assert.throws(() => validateStagingPlan(plan, sources), /Activation in schema phase/);
  sources.set(module, "select net.http_post('https://fixture.invalid');");
  assert.throws(() => validateStagingPlan(plan, sources), /Activation in schema phase/);
});

test('does not accept an unsupported declaration that the baseline is ready', () => {
  const { plan, sources } = fixture();
  plan.baseline.available = true;
  assert.throws(() => validateStagingPlan(plan, sources), /baseline gate closed/);
});

test('movement search and history are ordered after their shared price-history index', () => {
  const plan = JSON.parse(readFileSync(new URL('../supabase/staging-plan.json', import.meta.url), 'utf8'));
  const files = plan.schema.map(entry => entry.file);
  const priceHistory = 'staged/warehouse_private_price_history.sql';
  const movementHistory = 'staged/inventory_movement_history.sql';
  const movementSearch = 'staged/inventory_movement_search.sql';
  assert.ok(files.indexOf(priceHistory) >= 0);
  assert.ok(files.indexOf(movementHistory) > files.indexOf(priceHistory));
  assert.ok(files.indexOf(movementSearch) > files.indexOf(movementHistory));
  assert.ok(plan.schema.find(e => e.file === movementHistory).after.includes(priceHistory));
  assert.ok(plan.schema.find(e => e.file === movementSearch).after.includes(movementHistory));
});
