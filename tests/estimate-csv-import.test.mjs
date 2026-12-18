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

test('estimate reimport preserves explicitly exported room labels without granting a project zone', async () => {
  const { readEstimateWorksheet } = await import('../modules/estimate-csv-import.js');
  const { estimateRows } = await import('../modules/pdf-estimate.js');
  const original=[
    {label:'Підготовка',unit:'м²',quantity:4,kind:'work',roomLabel:'Кухня',page:2,rate:180,amount:720},
    {label:'Підготовка',unit:'м²',quantity:2.5,kind:'work',roomLabel:'Коридор',page:3,rate:180,amount:450},
    {label:'Плінтус',unit:'м',quantity:3,kind:'material'},
  ];
  const csv=readEstimateCsv(estimateCsv(original));
  const worksheet=readEstimateWorksheet(estimateRows(original).map((row,index)=>({
    position:index+1,cells:row.map(value=>String(value??'')),
  })));
  for(const {rows,issues} of [csv,worksheet]){
    assert.deepEqual(issues,[]);
    assert.deepEqual(rows.map(row=>[row.label,row.quantity,row.roomLabel]),[
      ['Підготовка',4,'Кухня'],['Підготовка',2.5,'Коридор'],['Плінтус',3,undefined],
    ]);
    assert.ok(rows.every(row=>row.zoneId===undefined&&row.roomSource===undefined&&!row.approved&&row.workerRate===''&&row.customerRate===''));
  }
  assert.throws(()=>readEstimateCsv('Name;Unit;Qty;Приміщення з PDF;Приміщення з PDF\nTile;m2;2;A;B'),/окремі стовпці/);
  assert.deepEqual(readEstimateCsv('Name;Unit;Qty;Приміщення з PDF\nTile;m2;2;'+ 'A'.repeat(121)).issues,[2]);
});


test('a small exact decimal survives a UTF-8 BOM estimate CSV exchange', () => {
  const received=readEstimateCsv('\uFEFFПозиція,Одиниця,Обсяг,Тип\r\nПеревірка,м²,"0,0000001",Робота\r\nВеликий обсяг,м²,"999999999999,5",Робота\r\n');
  assert.deepEqual(received.issues,[]);
  assert.equal(received.rows[0].quantity,0.0000001);
  const output=estimateCsv(buildReviewedEstimate(received.rows.map(row=>({...row,approved:true})), 'worker'));
  assert.equal(output.codePointAt(0),0xFEFF);
  assert.match(output,/"0\.0000001"/u);
  const reopened=readEstimateCsv(output);
  assert.deepEqual(reopened.issues,[]);
  assert.deepEqual(reopened.rows.map(row=>row.quantity),[0.0000001,999999999999.5]);
  assert.equal(reopened.rows[0].unit,'м²');
  assert.equal(reopened.rows[0].approved,false);
});
