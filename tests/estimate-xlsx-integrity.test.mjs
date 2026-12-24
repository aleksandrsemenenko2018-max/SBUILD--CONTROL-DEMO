import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openEstimateZip } from '../modules/estimate-xlsx-zip.js';
import { workbookParts } from '../modules/spreadsheet.js';
import { zipSync } from '../modules/vendor-fflate.js';

test('an accidental byte change cannot silently replace a valid XLSX amount', async () => {
  const sheet = 'xl/worksheets/sheet1.xml';
  const files = Object.fromEntries(Object.entries(workbookParts([
    ['Позиція', 'Одиниця', 'Обсяг', 'Тип'], ['Синтетичний рядок','м²',12.75,'Робота'],
  ])).map(([path, content]) => [path, new TextEncoder().encode(content)]));
  const valid = Buffer.from(zipSync(files, {level:0}));
  assert.match(await openEstimateZip(valid)(sheet), /<v>12\.75<\/v>/);
  const damaged = Buffer.from(valid);
  const amount = damaged.indexOf(Buffer.from('<v>12.75</v>'));
  assert.ok(amount >= 0, 'stored numeric cell is present');
  damaged[amount + 3] = '9'.charCodeAt(0);
  await assert.rejects(openEstimateZip(damaged)(sheet), /цілісність XLSX/);
});

test('valid small numeric estimate quantities survive XLSX export and import', async () => {
  const { estimateRows } = await import('../modules/pdf-estimate.js');
  const { readEstimateWorksheet } = await import('../modules/estimate-csv-import.js');
  const rows = estimateRows([{ label: 'Синтетичний рядок', unit: 'м³', quantity: 0.000000125, kind: 'work' }]);
  const files = Object.fromEntries(Object.entries(workbookParts(rows)).map(([path, content]) =>
    [path, new TextEncoder().encode(content)]));
  const sheetXml = await openEstimateZip(zipSync(files))('xl/worksheets/sheet1.xml');
  const amount = /<c r="C2"><v>([^<]+)<\/v><\/c>/.exec(sheetXml)?.[1];
  assert.ok(amount, 'quantity is a numeric, not a text cell');
  const imported = readEstimateWorksheet(rows.map((cells, index) => ({
    position: index + 1,
    cells: cells.map((value, column) => index === 1 && column === 2 ? amount : String(value ?? '')),
  })));
  assert.deepEqual(imported.issues, []);
  assert.equal(imported.rows[0].quantity, rows[1][2]);
});
