import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readWorkerReportPeriod, summarizeWorkerReports, workerReportPeriod } from '../modules/worker-report-periods.js';

test('weekly periods include Monday and Sunday across month, year and DST boundaries', () => {
  assert.deepEqual(workerReportPeriod({ mode: 'week', week: '2026-01-01' }),
    { start: '2025-12-29', end: '2026-01-04' });
  assert.deepEqual(workerReportPeriod({ mode: 'week', week: '2026-03-29' }),
    { start: '2026-03-23', end: '2026-03-29' });
  assert.deepEqual(workerReportPeriod({ mode: 'week', week: '2026-03-30' }),
    { start: '2026-03-30', end: '2026-04-05' });
});

test('custom periods allow one day and reject missing, invalid or reversed dates', () => {
  assert.deepEqual(workerReportPeriod({ mode: 'custom', start: '2028-02-29', end: '2028-02-29' }),
    { start: '2028-02-29', end: '2028-02-29' });
  for (const start of ['', '2026-02-29', '2026-03-02', '0000-12-31', '2026-3-1']) {
    assert.equal(workerReportPeriod({ mode: 'custom', start, end: '2026-03-01' }), null);
  }
  assert.equal(workerReportPeriod({ mode: 'week', week: '2026-04-31' }), null);
});

const scope = { actor: 'worker', project: 'site', start: '2026-03-01', end: '2026-03-12' };
const row = (id, overrides = {}) => ({
  id: String(id).padStart(4, '0'), project_id: 'site', worker_id: 'worker', work_date: '2026-03-10',
  quantity: 2.25, unit: 'м²', description: 'Звіт', status: 'submitted',
  worker_rate: 999, client_rate: 1999, ...overrides,
});

function simulatedDatabase(pages) {
  const queries = [];
  const db = { from(table) {
    const calls = [];
    queries.push([table, calls]);
    const builder = {
      then(resolve, reject) { return Promise.resolve(pages.shift()).then(resolve, reject); },
    };
    for (const name of ['select', 'eq', 'gte', 'lte', 'order', 'limit', 'gt']) {
      builder[name] = (...args) => { calls.push([name, ...args]); return builder; };
    }
    return builder;
  } };
  return { db, queries };
}

test('queries an explicit worker, project and inclusive range, paginates, and strips rates', async () => {
  const page = Array.from({ length: 200 }, (_, index) => row(index));
  const { db, queries } = simulatedDatabase([
    { data: page, count: 206 },
    { data: [
      row(200, { work_date: scope.end, unit: 'шт' }),
      row(201, { work_date: scope.start }),
      row(202, { work_date: '2026-03-13' }),
      row(203, { work_date: '2026-02-28' }),
      row(204, { worker_id: 'other user' }),
      row(205, { project_id: 'other object' }),
    ] },
  ]);
  const rows = await readWorkerReportPeriod(db, scope);
  assert.deepEqual(queries, [
    ['sbuild_work_reports', [
      ['select', 'id,project_id,worker_id,work_date,description,quantity,unit,status', { count: 'exact' }],
      ['eq', 'worker_id', scope.actor], ['eq', 'project_id', scope.project],
      ['gte', 'work_date', scope.start], ['lte', 'work_date', scope.end],
      ['order', 'id'], ['limit', 200],
    ]],
    ['sbuild_work_reports', [
      queries[0][1][0].slice(0, 2), ...queries[0][1].slice(1), ['gt', 'id', page.at(-1).id],
    ]],
  ]);
  assert.equal(rows.length, 202);
  assert.equal(rows[0].work_date, scope.end);
  assert.equal(rows.at(-1).work_date, scope.start);
  assert.ok(rows.every(item => !('worker_rate' in item) && !('client_rate' in item)));
  assert.deepEqual(summarizeWorkerReports(rows), new Map([['шт', 2.25], ['м²', 452.25]]));
});

test('scope invalidation while a page is pending clears that request and stops pagination', async () => {
  const pending = Promise.withResolvers();
  const { db, queries } = simulatedDatabase([pending.promise]);
  let current = true;
  const loading = readWorkerReportPeriod(db, scope, () => current);
  current = false;
  pending.resolve({ data: Array.from({ length: 200 }, (_, index) => row(index)) });
  assert.deepEqual(await loading, []);
  assert.equal(queries.length, 1);
});

test('a failed later page never returns partial totals', async () => {
  const { db } = simulatedDatabase([
    { data: Array.from({ length: 200 }, (_, index) => row(index)) },
    { data: null, error: { message: 'Network offline' } },
  ]);
  await assert.rejects(readWorkerReportPeriod(db, scope), /unavailable/);
});

test('server-capped short pages do not silently cut the report or its totals', async () => {
  const capped = simulatedDatabase([
    { data: [row(1), row(2)], count: 5 },
    { data: [row(3), row(4)] },
    { data: [row(5)] },
  ]);
  const complete = await readWorkerReportPeriod(capped.db, scope);
  assert.deepEqual(complete.map(item => item.id), ['0001', '0002', '0003', '0004', '0005']);
  assert.equal(summarizeWorkerReports(complete).get('м²'), 11.25);
  assert.deepEqual(capped.queries.map(([, calls]) => calls.at(-1)), [
    ['limit', 200], ['gt', 'id', '0002'], ['gt', 'id', '0004'],
  ]);
  const short = simulatedDatabase([{ data: [row(1)], count: 1 }]);
  assert.equal((await readWorkerReportPeriod(short.db, scope)).length, 1);
  assert.equal(short.queries.length, 1, 'a confirmed single page needs no follow-up read');
  const cutOff = simulatedDatabase([{ data: [row(1)], count: 2 }, { data: [] }]);
  await assert.rejects(readWorkerReportPeriod(cutOff.db, scope), /incomplete/);
  const noCount = simulatedDatabase([{ data: [row(1)] }, { data: [row(2)] }, { data: [] }]);
  assert.equal((await readWorkerReportPeriod(noCount.db, scope)).length, 2);
});
