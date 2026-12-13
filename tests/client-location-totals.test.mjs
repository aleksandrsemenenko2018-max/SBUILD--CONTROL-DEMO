import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clientLocationTotals, clientWorkTypeTotals } from '../modules/client-location-totals.js';
import { workbookParts } from '../modules/spreadsheet.js';
import { buildPublishedClientReport, clientReportXlsxRows, clientLocationRows, clientLocationCsv } from '../modules/client-report.js';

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
  const details = clientLocationRows(locationTotals);
  const workbook = workbookParts(original, [{ name: 'Поверхи та приміщення', rows: details }]);
  assert.equal(workbook['xl/worksheets/sheet1.xml'], workbookParts(original)['xl/worksheets/sheet1.xml']);
  assert.match(workbook['xl/workbook.xml'], /name="Поверхи та приміщення" sheetId="2" r:id="rId2"/u);
  assert.match(workbook['xl/_rels/workbook.xml.rels'], /Id="rId2".*Target="worksheets\/sheet2.xml"/u);
  assert.match(workbook['xl/worksheets/sheet2.xml'], /Не зафіксовано/u);
  assert.match(clientLocationCsv(details), /"Поверх","Поверх 1","5\.05",""/u);
  assert.doesNotMatch(clientLocationCsv(details), /12\.22/u);
  assert.throws(() => workbookParts(original, [{ name: 's-build', rows: details }]), /назва/);
  assert.throws(() => clientLocationTotals(operations, dimensions.slice(1)), /неповна/);
  assert.throws(() => clientLocationTotals(operations, [...dimensions, dimensions[0]]), /Некоректна/);
});

test('work-type totals use only explicit frozen labels and keep older operations unclassified', () => {
  const operations = [
    { operation_id: 'a', subtotal: 100, description: 'internal description' },
    { operation_id: 'b', subtotal: 37 },
    { operation_id: 'old', subtotal: 90, description: 'not a work type' }
  ];
  const totals = clientWorkTypeTotals(operations, [
    { operation_id: 'a', work_type: 'Оздоблення' },
    { operation_id: 'b', work_type: 'Оздоблення' },
    { operation_id: 'old', work_type: null }
  ]);
  assert.deepEqual(totals, { entries: [{ label: 'Оздоблення', cents: 137 }], unclassified: 1 });
  const csv = clientLocationCsv(clientLocationRows(null, totals));
  assert.match(csv, /"Вид роботи","Оздоблення","1\.37"/u);
  assert.match(csv, /"Вид роботи","Не зафіксовано","","1"/u);
  assert.doesNotMatch(csv, /internal description|not a work type/);
});
