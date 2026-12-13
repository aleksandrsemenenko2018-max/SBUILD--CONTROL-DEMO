import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clientLocationTotals } from '../modules/client-location-totals.js';
import { buildPublishedClientReport, clientReportXlsxRows } from '../modules/client-report.js';

test('adds separate location totals from frozen IDs without changing the invoice', () => {
  const operations = [
    { operation_id: 'a', subtotal: 101, quantity: 1, description: 'A' },
    { operation_id: 'b', subtotal: 202, quantity: 2, description: 'B' },
    { operation_id: 'c', subtotal: 404, quantity: 4, description: 'C' },
    { operation_id: 'old', subtotal: 505, quantity: 5, description: 'Old' }
  ];
  const dimensions = [
    { operation_id: 'a', floor_id: 'floor1', floor_label: 'Поверх 1', room_id: 'room1', room_label: 'Кімната' },
    { operation_id: 'b', floor_id: 'floor2', floor_label: 'Поверх 2', room_id: 'room2', room_label: 'Кімната' },
    { operation_id: 'c', floor_id: 'floor1', floor_label: 'Поверх 1', room_id: 'room1', room_label: 'Кімната' },
    { operation_id: 'old', floor_id: null, floor_label: null, room_id: null, room_label: null }
  ];
  const report = buildPublishedClientReport('QA', { start: '2026-11-23', end: '2026-11-29' }, operations, [],
    [{ date: '2026-11-28', kind: 'material', description: 'Матеріал', subtotal: 10 }]);
  const original = clientReportXlsxRows(report);
  const locationTotals = clientLocationTotals(operations, dimensions);
  assert.deepEqual(locationTotals, {
    floors: [{ label: 'Поверх 1', cents: 505 }, { label: 'Поверх 2', cents: 202 }],
    rooms: [{ label: 'Поверх 1 / Кімната', cents: 505 }, { label: 'Поверх 2 / Кімната', cents: 202 }],
    missingFloors: 1, missingRooms: 1
  });
  assert.equal(report.knownTotal, 1212);
  assert.equal(report.publishedTotal, 1222);
  assert.deepEqual(clientReportXlsxRows({ ...report, locationTotals }), original);
  assert.throws(() => clientLocationTotals(operations, dimensions.slice(1)), /неповна/);
  assert.throws(() => clientLocationTotals(operations, [...dimensions, dimensions[0]]), /Некоректна/);
});
