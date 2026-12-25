import assert from 'node:assert/strict';
import test from 'node:test';
import { buildClientReport, canAttachClientPhoto, clientPhotoCaption, clientReportCsv, clientReportRows, clientReportXlsxRows, readClientReportSnapshot, reportWeek } from '../modules/client-report.js';

import { workbookParts } from '../modules/spreadsheet.js';

const period = reportWeek('2024-02-27');

test('uses seven calendar days across month boundaries and validates dates', () => {
  assert.deepEqual(period, { start: '2024-02-27', end: '2024-03-04' });
  assert.throws(() => reportWeek('2024-02-30'), /коректну дату/);
  assert.throws(() => reportWeek(''), /коректну дату/);
});

test('exports only approved work in the period with client rates and hierarchical zone names', () => {
  const approved = {
    id: 'approved', status: 'owner_approved', work_date: '2024-02-29',
    zone_id: 'segment', description: 'Підготовка стін', quantity: 3,
    unit: 'м²', client_rate: 0.335, worker_rate: 500, worker_id: 'private-worker',
    receipt_path: 'private-receipt'
  };
  const report = buildClientReport('Київ', period, [
    approved,
    { ...approved, id: 'unpriced', client_rate: null },
    { ...approved, id: 'draft', status: 'submitted' },
    { ...approved, id: 'outside', work_date: '2024-03-05' }
  ], [
    { id: 'segment', name: 'Сегмент A', parent_id: 'room' },
    { id: 'room', name: 'Кімната 2', parent_id: 'floor' },
    { id: 'floor', name: 'Поверх 1', parent_id: null }
  ]);
  assert.deepEqual(report.groups, [['Поверх 1 / Кімната 2 / Сегмент A', [
    { id: 'approved', date: '2024-02-29', description: 'Підготовка стін', quantity: '3', unit: 'м²', subtotal: 101 },
    { id: 'unpriced', date: '2024-02-29', description: 'Підготовка стін', quantity: '3', unit: 'м²', subtotal: null }
  ]]]);
  assert.equal(report.knownTotal, 101);
  assert.equal(report.unpricedCount, 1);
  assert.doesNotMatch(JSON.stringify(report), /private|500/);
});

test('handles finished work with no zone or a cyclic hierarchy', () => {
  const work = { id: 'approved', status: 'owner_approved', work_date: period.start, quantity: 3, client_rate: 0, client_price_status:'approved' };
  const report = buildClientReport('Об’єкт', period, [work, { ...work, id: 'cyclic', zone_id: 'a' }], [
    { id: 'a', name: 'Зона A', parent_id: 'b' },
    { id: 'b', name: 'Зона B', parent_id: 'a' }
  ]);
  assert.deepEqual(report.groups.map(([zone]) => zone), ['Без зони', 'Зона B / Зона A']);
  assert.equal(report.unpricedCount, 0);
});

test('only offers the relevant photo stages and fixed customer captions', () => {
  assert.equal(clientPhotoCaption('before'), 'До початку');
  assert.equal(clientPhotoCaption('after'), 'Після завершення');
  assert.equal(clientPhotoCaption('hidden_before_close'), 'Прихована робота перед закриттям');
  assert.equal(clientPhotoCaption('hidden_recheck'), 'Повторна перевірка перед закриттям');
  assert.equal(clientPhotoCaption('during'), undefined);
});

test('rejects foreign and traversing photo storage paths', () => {
  const data = { report_id: 'report', stage: 'before' };
  assert.ok(canAttachClientPhoto('project', { ...data, storage_path: 'project/report/image.png' }));
  for (const path of ['elsewhere/report/image.png', 'project/report/../image.png', 'project/report/%2E%2E/image.png', 'project/report/image.svg']) {
    assert.ok(!canAttachClientPhoto('project', { ...data, storage_path: path }));
  }
});

test('quotes CSV cells and neutralizes formula-like values from project data', () => {
  const report = buildClientReport('=1+1', period, [{
    id: 'work', status: 'owner_approved', work_date: period.start,
    description: '  +HYPERLINK("https://example.invalid")', quantity: '3', unit: 'м²', client_rate: 15.5
  }], []);
  const csv = clientReportCsv(report);
  assert.equal(csv.charCodeAt(0), 0xFEFF);
  assert.ok(csv.includes(`"'=1+1","2024-02-27","2024-03-04"`));
  assert.ok(csv.includes(`"'  +HYPERLINK(""https://example.invalid"")","3","м²","46.50",""\r\n`));
});

test('loads a stored report with exact totals and ignores private snapshot keys', async () => {
  const snapshot = {
    project: 'Об’єкт', period: { start: '2026-11-23', end: '2026-11-29' },
    groups: [['Зона', [{ date: '2026-11-24', description: 'Монтаж', quantity: '2', unit: 'м²', subtotal: 12300, worker_rate: 991 }]]],
    knownTotal: 12300, unpricedCount: 0
  };
  const report = readClientReportSnapshot(snapshot, '2026-11-23');
  assert.doesNotMatch(JSON.stringify(report), /worker_rate|991/);
  assert.equal(report.groups[0][1][0].subtotal, 12300);
  assert.throws(() => readClientReportSnapshot({ ...snapshot, knownTotal: 151 }, '2026-11-23'), /Підсумок/);
  assert.throws(() => readClientReportSnapshot(snapshot, '2026-11-30'), /Некоректний/);
});

test('exports separate customer-approved material and service lines and ignores private fields', () => {
  const charge = {
    date: period.start, kind: 'material', description: '+Штукатурка', subtotal: 1234,
    private_cost: 999999, approved_by: 'private-user'
  };
  const report = buildClientReport('Об’єкт', period, [], [], [charge]);
  assert.equal(report.chargeTotal, 1234);
  assert.equal(report.knownTotal, 0);
  const csv = clientReportCsv(report);
  assert.match(csv, /Матеріали · \+Штукатурка.*12\.34/);
  assert.doesNotMatch(csv, /999999|private-user/);
  assert.deepEqual(readClientReportSnapshot(report, period.start).charges, [
    { date: period.start, kind: 'material', description: '+Штукатурка', subtotal: 1234 }
  ]);
  assert.throws(() => buildClientReport('Об’єкт', period, [], [], [
    { ...charge, date: '2024-02-30' }
  ]), /додаткова позиція/);
});

test('draft keeps zonal subtotals but refuses incomplete downloads', () => {
  const work = { status: 'owner_approved', work_date: period.start, quantity: '3', unit: 'м²', client_rate: 0.335 };
  const report = buildClientReport('Об’єкт', period, [
    { ...work, id: 'a', zone_id: 'a' },
    { ...work, id: 'unpriced', zone_id: 'a', client_rate: null },
    { ...work, id: 'b', zone_id: 'b', client_rate: 2 }
  ], [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], [
    { date: period.start, kind: 'material', description: 'Фарба', subtotal: 1234 }
  ]);
  const rows = clientReportRows(report);
  assert.deepEqual(rows.filter(row => !row[4]).map(row => [row[3], row[5], row[9]]), [
    ['', 'Разом матеріали', 12.34],
    ['A', 'Підсумок зони (позиції із зазначеною ціною)', 1.01],
    ['B', 'Підсумок зони', 6],
    ['', 'Сума робіт із зазначеною ціною', 7.01]
  ]);
  assert.throws(()=>clientReportCsv(report),/Чернетка/);
  assert.throws(()=>clientReportXlsxRows(report),/Чернетка/);
  assert.equal(rows.filter(row => row[3] === 'A' && row[4])[1][8], '');
  assert.equal(rows.slice(1).reduce((total, row) => total + Math.round(Number(row[8]) * 100), 0), 1935);
});

test('Excel recalculates zone, work and charge subtotals from customer amounts only', () => {
  const approved = { id: 'approved', status: 'owner_approved', work_date: '2024-02-29',
    zone_id: 'one', description: '=SUM(J1:J2)', quantity: 3, unit: 'шт', client_rate: 0.335, worker_rate: 9999 };
  const report = buildClientReport('Об’єкт', period, [
    approved,
    { ...approved, id: 'zero', client_rate: 0, client_price_status:'approved' },
    { ...approved, id: 'other-zone', zone_id: 'two', quantity: 1, client_rate: 5 }
  ], [{ id: 'one', name: 'Зона А' }, { id: 'two', name: 'Зона Б' }], [
    { date: '2024-03-01', kind: 'material', description: 'Матеріали', subtotal: 249 },
    { date: '2024-03-02', kind: 'other', description: 'Сервіс', subtotal: 1101 }
  ]);
  report.publishedTotal = 1951;
  const sheet = workbookParts(clientReportXlsxRows(report))['xl/worksheets/sheet1.xml'];
  const totals = [...sheet.matchAll(/<c r="(J\d+)"><f>([^<]+)<\/f><v>([^<]+)<\/v><\/c>/g)]
    .map(([, cell, formula, cached]) => [cell, formula, Number(cached)]);
  const expected = [
    ['J3', 'ROUND(SUM(I2:I2),2)', 2.49],
    ['J6', 'ROUND(SUM(I4:I5),2)', 1.01],
    ['J8', 'ROUND(SUM(I7:I7),2)', 5],
    ['J9', 'ROUND(SUM(I4:I8),2)', 6.01],
    ['J11', 'ROUND(SUM(I10:I10),2)', 11.01],
    ['J12', 'ROUND(SUM(I2:I11),2)', 19.51]
  ];
  assert.deepEqual(totals, expected);
  for (const [cell, formula, cached] of totals) {
    const [, first, last] = /I(\d+):I(\d+)/.exec(formula);
    const rows = clientReportRows(report);
    const sum = rows.slice(Number(first) - 1, Number(last))
      .reduce((cents, row) => cents + Math.round(Number(row[8] || 0) * 100), 0);
    assert.equal(sum / 100, cached);
    assert.equal(cached, rows[Number(cell.slice(1)) - 1][9]);
  }
  assert.equal(clientReportRows(report)[4][8],0);
  assert.match(sheet, /<c r="F4" t="inlineStr">.*=SUM\(J1:J2\)/);
  assert.doesNotMatch(sheet, /9999|<f>=SUM/);
  const csv = clientReportCsv(report);
  assert.ok(csv.indexOf('Матеріали · Матеріали') < csv.indexOf('SUM(J1:J2)'));
  assert.doesNotMatch(csv, /ROUND\(SUM/);
});

test('published operations preserve exact cents and reject duplicate lines', async () => {
  const { buildPublishedClientReport } = await import('../modules/client-report.js');
  const period = { start: '2026-11-23', end: '2026-11-29' };
  const row = { operation_id: 'wall', description: 'Стіна', quantity: 100, unit: 'м²', subtotal: 1250001 };
  const report = buildPublishedClientReport('Об’єкт', period, [row], []);
  assert.equal(report.knownTotal, 1250001);
  assert.equal(report.groups[0][1][0].quantity, '100');
  assert.throws(() => buildPublishedClientReport('Об’єкт', period, [row, row], []), /Некоректний/);
});

test('accepts exact calendar windows and keeps the weekly default', async () => {
  const { reportPeriod } = await import('../modules/client-report.js');
  assert.deepEqual(reportPeriod('2026-11-23', ''), { start: '2026-11-23', end: '2026-11-29' });
  assert.deepEqual(reportPeriod('2026-11-25', '2026-12-08'), { start: '2026-11-25', end: '2026-12-08' });
  assert.throws(() => reportPeriod('2026-11-25', '2026-11-24'), /межі/);
  assert.throws(() => reportPeriod('2026-11-25', '2026-11-31'), /межі/);
});

test('issued reports use frozen zone labels and reject incomplete headings', async () => {
  const { buildPublishedClientReport, frozenPublicationHeadings } = await import('../modules/client-report.js');
  const period = { start: '2026-11-23', end: '2026-11-29' };
  const operations = [{ operation_id: 'op', zone_id: 'zone', description: 'Стіна', quantity: 100, unit: 'м²', subtotal: 1250000 }];
  const headings = [{ operation_id: 'op', project_name: 'Виданий об’єкт', zone_label: 'Поверх / Кімната / А1' }];
  const issued = frozenPublicationHeadings(operations, headings);
  const report = buildPublishedClientReport(issued.projectName, period, issued.operations, issued.zones);
  assert.equal(report.project, 'Виданий об’єкт');
  assert.equal(report.groups[0][0], 'Поверх / Кімната / А1');
  assert.equal(report.knownTotal, 1250000);
  assert.throws(() => frozenPublicationHeadings(operations, []), /недоступні/);
  assert.throws(() => frozenPublicationHeadings(operations, [...headings, ...headings]), /некоректні/);
});

test('exports approved material quantities and unit prices without changing the payable total', () => {
  const material = {
    date: period.start, kind: 'material', description: 'Шпаклівка', subtotal: 306128,
    unit: 'кг', quantity: '24.5', unitPriceCents: 12495, purchase_price: 100000
  };
  const report = buildClientReport('Об’єкт', period, [], [], [material]);
  assert.deepEqual(clientReportRows(report)[1].slice(5), [
    'Матеріали · Шпаклівка', '24.5', 'кг', 3061.28, '', 124.95
  ]);
  const sheet = workbookParts(clientReportXlsxRows(report))['xl/worksheets/sheet1.xml'];
  assert.match(sheet, /<c r="G2"><v>24\.5<\/v><\/c>/);
  assert.match(sheet, /<c r="K2"><v>124\.95<\/v><\/c>/);
  assert.match(clientReportCsv(report), /"24\.5","кг","3061\.28","","124\.95"/);
  assert.doesNotMatch(sheet, /purchase_price|100000/);
  assert.throws(() => buildClientReport('Об’єкт', period, [], [], [{ ...material, subtotal: 1 }]), /сума/i);
});

test('client CSV and XLSX start with existing financial facts and exclude them from payable formulas', () => {
  const report=buildClientReport('Об’єкт QA',period,[
    {id:'work',date:period.start,work_date:period.start,description:'Робота QA',quantity:'1',unit:'м²',status:'owner_approved',client_rate:7.01,worker_rate:98765}
  ],[],[
    {date:period.start,kind:'material',description:'Матеріал QA',quantity:'2',unit:'шт',unitPriceCents:123,subtotal:246},
    {date:period.start,kind:'other',description:'Сервіс QA',subtotal:101}
  ]);
  report.financialBalance=[{label:'Отримано QA',cents:12345}];
  report.foreignPayments=[{date:period.end,original:'3.00 EUR',booked:'127.00 UAH'}];
  report.publishedTotal=1048;
  report.purchasePlan=[{planned_on:period.end,description:'Майбутня закупівля QA',quantity:'3',unit:'шт'}];
  const rows=clientReportRows(report);
  assert.deepEqual(rows.slice(1,5).map(row=>row[5]),['Отримано QA','3.00 EUR · облік: 127.00 UAH (вже у балансі)','Матеріали · Матеріал QA','Разом матеріали']);
  assert.deepEqual(rows[3].slice(6),['2','шт',2.46,'',1.23]);
  assert.equal(rows[1][9],123.45);
  assert.equal(rows.at(-1)[5],'Майбутня закупівля QA');
  const payable=rows.findIndex(row=>row[5]==='Разом до оплати');
  assert.equal(rows[payable][9],10.48);
  const sheet=workbookParts(clientReportXlsxRows(report))['xl/worksheets/sheet1.xml'];
  assert.match(sheet,new RegExp('<c r="J'+(payable+1)+'"><f>ROUND\\(SUM\\(I4:I'+payable+'\\),2\\)</f><v>10\\.48</v>'));
  assert.doesNotMatch(sheet,/98765/);
  const csv=clientReportCsv(report);
  assert.ok(csv.indexOf('Отримано QA')<csv.indexOf('Матеріали · Матеріал QA'));
  assert.ok(csv.indexOf('Майбутня закупівля QA')>csv.indexOf('Разом до оплати'));
});
