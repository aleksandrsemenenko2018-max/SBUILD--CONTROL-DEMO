import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { readEstimateCsv } from '../modules/estimate-csv-import.js';
import { buildReviewedEstimate, estimateCsv } from '../modules/pdf-estimate.js';

test('imports a real estimate fixture without rates or implicit approval', async () => {
  const input = await readFile(new URL('./fixtures/existing-estimate.csv', import.meta.url), 'utf8');
  const { rows, issues } = readEstimateCsv(input);
  assert.deepEqual(issues, [4]);
  assert.deepEqual(rows.map(row => [row.label, row.unit, row.quantity, row.kind, row.approved]), [
    ['Фарба "Біла"; матова', 'л', 4.2, 'material', false], ['Панель', 'шт.', 3, '', false]
  ]);
  assert.equal(rows[0].basis.description, 'Запис CSV №2: 4,2 L');
  assert.equal(rows[0].workerRate, '');
  assert.equal(rows[0].customerRate, '');
  assert.doesNotMatch(JSON.stringify(rows), /987654|4148146|765432/);
  assert.deepEqual(buildReviewedEstimate(rows, 'customer'), []);
  assert.throws(() => buildReviewedEstimate([{ ...rows[1], approved: true }], 'customer'));
});

test('understands quoted commas, multiline labels, a UTF-8 BOM and neutral header aliases', () => {
  const { rows, issues } = readEstimateCsv('\uFEFFDescription,Unit,Qty,Type\r\n"Wall, north\r\ncoat",m2,"12,75",work\r\n');
  assert.deepEqual(issues, []);
  assert.deepEqual(rows.map(row => [row.label, row.unit, row.quantity, row.kind]),
    [['Wall, north\ncoat', 'м²', 12.75, 'work']]);
});

test('round-trips the reviewed S-BUILD schema without retaining audience rates or approval', () => {
  const original = [{ label: 'Фарба', unit: 'л', quantity: 4.2, rate: 200, amount: 840, page: 2,
    kind: 'material', basis: 'Old source' }];
  const { rows } = readEstimateCsv(estimateCsv(original));
  assert.equal(rows[0].kind, 'material');
  assert.equal(rows[0].quantity, 4.2);
  assert.equal(rows[0].page, null);
  assert.equal(rows[0].customerRate, '');
  assert.equal(rows[0].approved, false);
});

test('rejects ambiguous headers, invalid quoting and out-of-scope quantities', () => {
  assert.throws(() => readEstimateCsv('Name;Unit;Qty;Quantity\nTile;m2;2;2'), /окремі стовпці/);
  assert.throws(() => readEstimateCsv('Name;Unit;Qty;Type;Kind\nTile;m2;2;work;material'), /окремі стовпці/);
  assert.throws(() => readEstimateCsv('Name;Unit;Qty\n"unfinished;m;5'), /лапки/);
  assert.deepEqual(readEstimateCsv('Name;Unit;Qty;Type\nTile;m2;1e3;work\nTile;m2;0;work\nTile;m2;5;unknown')
    .issues, [2, 3, 4]);
});

test('CSV and XLSX row review reject silent decimal rounding but preserve exact quantities and source positions', async () => {
  const { readEstimateWorksheet } = await import('../modules/estimate-csv-import.js');
  const records = [
    ['Name','Unit','Qty','Type'],
    ['rounded upward','m2','999999999999.99999','work'],
    ['rounded to short decimal','m2','0.10000000000000001','work'],
    ['exact large','m2','999999999999.5','work'],
    ['exact trailing zeros','m2','00012,75000','work'],
    ['exact small','m2','0.0000001','work'],
  ];
  const sheetRows = records.map((cells,i)=>({cells,position:i*7+2}));
  const csv=readEstimateCsv(records.map(row=>row.join(';')).join('\n'));
  const xlsx=readEstimateWorksheet(sheetRows);
  assert.deepEqual(csv.issues,[2,3]);
  assert.deepEqual(xlsx.issues,[9,16]);
  for(const result of [csv,xlsx]) {
    assert.deepEqual(result.rows.map(row=>[row.label,row.quantity]),[['exact large',999999999999.5],['exact trailing zeros',12.75],['exact small',0.0000001]]);
    assert.match(result.rows[1].basis.description,/00012,75000/);
    assert.ok(result.rows.every(row=>!row.approved&&row.workerRate===''&&row.customerRate===''));
  }
});
