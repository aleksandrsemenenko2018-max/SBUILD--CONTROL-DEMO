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
