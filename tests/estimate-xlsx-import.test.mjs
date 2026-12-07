import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { openEstimateZip } from '../modules/estimate-xlsx-zip.js';
import { readEstimateWorksheet } from '../modules/estimate-csv-import.js';

const fixture = new URL('./fixtures/existing-estimate.xlsx', import.meta.url);

test('opens the compressed real XLSX worksheet with bounded decompression', async () => {
  const bytes = await readFile(fixture);
  const read = openEstimateZip(bytes);
  assert.match(await read('xl/workbook.xml'), /<sheet name="Estimate"/);
  assert.match(await read('xl/worksheets/sheet1.xml'), /<f>2\+7<\/f><v>9<\/v>/);
  assert.equal(await read('xl/worksheets/missing.xml'), null);

  const damaged = Buffer.from(bytes);
  const footer = damaged.length - 22;
  const completeFirstHeader = damaged.readUInt32LE(footer + 16);
  damaged.writeUInt32LE(1, completeFirstHeader + 24);
  await assert.rejects(openEstimateZip(damaged)('[Content_Types].xml'), /розпакувати/);
});

test('preserves worksheet row addresses and excludes invalid required cells and old pricing', () => {
  const { rows, issues } = readEstimateWorksheet([
    { position: 1, cells: ['Позиція', 'Одиниця', 'Обсяг', 'Тип', 'Розцінка'] },
    { position: 2, cells: ['Суміш суха', 'KG', '12.75', 'Матеріал', '987654'] },
    { position: 3, cells: ['Календарна помилка', 'м²', ''] },
    { position: 5, cells: ['Формульний обсяг', 'м', ''] },
    { position: 8, cells: ['Монтаж панелі', 'm2', '6,25'] }
  ]);
  assert.deepEqual(issues, [3, 5]);
  assert.deepEqual(rows.map(({ label, unit, quantity, kind }) => [label, unit, quantity, kind]),
    [['Суміш суха', 'кг', 12.75, 'material'], ['Монтаж панелі', 'м²', 6.25, '']]);
  assert.equal(rows[1].basis.description, 'Запис XLSX №8: 6,25 m2');
  assert.doesNotMatch(JSON.stringify(rows), /987654/);
  assert.ok(rows.every(row => !row.approved && row.customerRate === '' && row.workerRate === ''));
});
