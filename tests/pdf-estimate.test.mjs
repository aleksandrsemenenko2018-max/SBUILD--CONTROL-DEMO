import assert from 'node:assert/strict';
import { test } from 'node:test';
import { workbookParts } from '../modules/spreadsheet.js';
import { normalizeEstimateImportRows } from '../modules/estimate-import-api.js';
import { buildReviewedEstimate, describeEstimateCandidateSource, describeEstimateReference, estimateCandidates, estimateCsv, estimateMaterialRequirement, estimateRows, positionedLines, positionedRows } from '../modules/pdf-estimate.js';

test('groups PDF text into positional table rows', () => {
  const at = (str, x, y, width) => ({ str, transform: [1, 0, 0, 1, x, y], width });
  assert.deepEqual(positionedLines([
    at('Spec', 20, 100, 30), at('12', 180, 80, 20), at('m²', 205, 80, 20),
    at('Painting', 20, 81, 50), { type: 'markedContent' }
  ]), ['Spec', 'Painting | 12 m²']);
});

test('extracts explicit quantities and labelled rectangles with evidence', () => {
  const { candidates, references } = estimateCandidates([{ page: 4, lines: [
    'Фарбування | 12,5 | м²', 'Матеріал: фарба 5 л', 'Площа стіни | 200 см × 3 м',
    'Переріз 450 мм × 200 мм', 'Специфікація 07', 'Фарбування без розмірів'
  ] }]);
  assert.deepEqual(candidates.map(x => [x.page, x.label, x.quantity, x.unit, x.kind]), [
    [4, 'Фарбування', 12.5, 'м²', 'work'], [4, 'Матеріал: фарба', 5, 'л', 'material'],
    [4, 'Площа стіни', 6, 'м²', 'work']
  ]);
  assert.deepEqual(references.map(x => x.source), ['Переріз 450 мм × 200 мм', 'Специфікація 07']);
});

test('requires review, separates rates, never fills missing values, and escapes CSV formulas', () => {
  const work = { approved: true, page: 1, label: '=test', quantity: 2, unit: 'м²', workerRate: '5', customerRate: '', kind: 'work' };
  const material = { ...work, label: 'Матеріал', kind: 'material', customerRate: '20' };
  const rows = [work, material, { ...work, approved: false }];
  const staff = buildReviewedEstimate(rows, 'worker');
  const customer = buildReviewedEstimate(rows, 'customer');
  assert.deepEqual(staff.map(row => row.amount), [10]);
  assert.deepEqual(customer.map(row => row.amount), [null, 40]);
  assert.ok(!('workerRate' in customer[0]));
  assert.match(estimateCsv(customer), /"'=test";"м²";"2";"";"";"1"/);
  assert.throws(() => buildReviewedEstimate([{ ...work, quantity: 0 }], 'worker'));
});

test('uses explicit material rates and reserve on approved quantities only', () => {
  const work = { label: 'Фарбування', kind: 'work', quantity: 12, unit: 'м²', approved: true };
  const input = { name: 'Фарба', unit: 'л', rate: '0.18', reserve: '10' };
  const material = estimateMaterialRequirement(work, input);
  assert.equal(material.quantity, 2.376);
  assert.equal(material.approved, false);
  assert.equal(material.customerRate, '');
  assert.match(material.source, /12 м² × 0.18 л\/м²/);
  assert.throws(() => estimateMaterialRequirement({ ...work, approved: false }, input));
  assert.throws(() => estimateMaterialRequirement(work, { ...input, rate: '' }));
});

test('reads labelled table columns without confusing rates and amounts with quantities', () => {
  const { candidates } = estimateCandidates([{ page: 3, lines: [
    '№ | Найменування | Од. вим. | Кількість | Ціна | Сума',
    '1 | Плитка | м² | 12,75 | 150 | 1912,50',
    '2 | Підсумок | м² | — | 150 | 1912,50',
    '3 | Кабель | м | 32 | 20 | 640',
    '4 | Матеріал: труба | мм | 20 | 12 | 240'
  ] }]);
  assert.deepEqual(candidates.map(row => [row.label, row.quantity, row.unit]), [
    ['Плитка', 12.75, 'м²'], ['Кабель', 32, 'м']
  ]);
  assert.match(candidates[0].source, /1912,50/);
});

test('derives quantities only for explicitly rectangular schedules with written units', () => {
  const { candidates, references } = estimateCandidates([{ page: 5, lines: [
    'Назва | Розрахунок | Довжина (мм) | Ширина | Висота, м | Кількість',
    'Панелі | Площа прямокутника | 2000 | 80 cm | — | 3',
    'Краї | Периметр прямокутника | 2000 | 80 cm | — | 1',
    'Блоки | Об’єм паралелепіпеда | 2500 | 2 m | 1.25 | 2',
    'Схема без одиниці | Площа прямокутника | 2000 | 80 | — | 1',
    'Непрямокутна деталь | Площа | 2000 | 80 cm | — | 1',
    'Суперечність | Площа прямокутника | 2 м | 80 cm | — | 1'
  ] }]);
  assert.deepEqual(candidates.map(({ label, quantity, unit }) => [label, quantity, unit]), [
    ['Панелі', 4.8, 'м²'], ['Краї', 5.6, 'м'], ['Блоки', 12.5, 'м³']
  ]);
  assert.match(candidates[0].calculation, /Довжина \(мм\)/);
  assert.equal(references.length, 3);
});

test('keeps sparse and right-aligned PDF table cells under their actual headers', () => {
  const row = (y, cells) => cells.map(([x, width, str]) => ({ str, width, transform: [1, 0, 0, 1, x, y] }));
  const items = [
    ...row(110, [[20, 60, 'Description'], [240, 20, 'Unit'], [310, 48, 'Quantity'], [410, 22, 'Rate'], [500, 46, 'Amount']]),
    ...row(90, [[20, 195, 'Plaster in the service room'], [247, 12, 'm2'], [336, 24, '12.75'], [530, 30, '1912.50']]),
    ...row(76, [[20, 65, 'Missing quantity'], [247, 12, 'm2'], [430, 20, '263'], [515, 30, '7101']]),
    ...row(62, [[20, 60, 'Missing unit'], [339, 18, '23'], [430, 20, '27']]),
    ...row(50, [[20, 34, 'Total:'], [247, 12, 'm2'], [337, 26, '277']]),
    ...row(38, [[20, 78, 'Ambiguous double'], [247, 12, 'm2'], [318, 10, '23'], [340, 10, '24']]),
    ...row(26, [[20, 92, 'Price almost in column'], [247, 12, 'm2'], [382, 10, '25'], [515, 30, '1000']])
  ];
  const result = estimateCandidates([{ page: 3, rows: positionedRows(items) }]);
  assert.deepEqual(result.candidates.map(row => [row.page, row.label, row.quantity, row.unit]), [
    [3, 'Plaster in the service room', 12.75, 'м²']
  ]);
  assert.match(result.candidates[0].source, /^Description \| Unit \| Quantity.*1912\.50/);
  assert.equal(result.references.length, 5);
  assert.match(result.references[0].source, /Missing quantity.*263/);
  assert.deepEqual(estimateCandidates([{ page: 5, rows: positionedRows(row(80, [[20, 120, 'Simple line 17 m2']])) }])
    .candidates.map(row => row.quantity), [17]);
});

test('normalizes equivalent source units without changing amounts or exposing private table columns', () => {
  const result = estimateCandidates([{ page: 2, lines: [
    'Покриття 7.25 m²', 'Засипка 2.7 m³', 'Матеріал: фарба 12 L', 'Матеріал: суміш 13 KG',
    'Матеріал: плитка 15 pcs', 'Матеріал: сипуча суміш 2 t',
    'Назва | Unit | Quantity | Price',
    'Робота | m2 | 12,75 | PRIVATE RATE 987654'
  ] }]);
  assert.deepEqual(result.candidates.map(({ quantity, unit }) => [quantity, unit]),
    [[7.25, 'м²'], [2.7, 'м³'], [12, 'л'], [13, 'кг'], [15, 'шт.'], [2, 'т'], [12.75, 'м²']]);
  const work = { ...result.candidates.at(-1), approved: true };
  const report = buildReviewedEstimate([work, { ...work, quantity: 13 }], 'customer');
  assert.equal(report[0].basis, 'Обсяг у PDF: 12,75 m2');
  assert.equal(report[1].basis, 'Скориговано під час перевірки. Обсяг у PDF: 12,75 m2');
  assert.ok(!Object.hasOwn(report[0], 'source'));
  const exported = estimateCsv(report);
  assert.match(exported, /Підстава обсягу/);
  assert.doesNotMatch(exported, /PRIVATE RATE|987654/);
  const worksheet = workbookParts(estimateRows(report))['xl/worksheets/sheet1.xml'];
  assert.match(worksheet, /<c r="C2"><v>12[.]75<\/v><\/c>/);
  assert.match(worksheet, /Обсяг у PDF: 12,75 m2/);
  assert.doesNotMatch(worksheet, /PRIVATE RATE|987654/);
});

test('preserves the drawing measurements and page through calculated lines', () => {
  const { candidates: [work] } = estimateCandidates([{ page: 5, lines: [
    'Назва | Розрахунок | Довжина (мм) | Ширина | Кількість',
    'Панелі | Площа прямокутника | 2000 | 80 cm | 3'
  ] }]);
  const reviewedWork = { ...work, approved: true };
  const material = estimateMaterialRequirement(reviewedWork, { name: 'Фарба', unit: 'л', rate: 0.25, reserve: 0 });
  assert.equal(material.page, 5);
  const reviewed = buildReviewedEstimate([reviewedWork, { ...material, approved: true }], 'customer');
  assert.equal(reviewed[0].basis, 'Розрахунок за розмірами PDF: 2000 мм × 80 cm · кількість 3');
  assert.equal(reviewed[1].basis, 'Розрахунок потреби за погодженим обсягом роботи');
  assert.deepEqual(reviewed.map(row => row.page), [5, 5]);
});

test('groups approved outputs by explicit PDF room headings without assigning an unknown room', () => {
  const { candidates } = estimateCandidates([
    { page: 1, lines: ['Кімната: Кухня', 'Штукатурка 12,5 м²', 'Приміщення: Хол', 'Фарбування 7 м²'] },
    { page: 2, lines: ['Робота без прив’язки 2 м²', 'Room: Кухня', 'Ґрунтування 12,5 м²'] },
  ]);
  assert.deepEqual(candidates.map(row => [row.page, row.quantity, row.roomLabel, row.roomSource]), [
    [1, 12.5, 'Кухня', 'Кімната: Кухня'],
    [1, 7, 'Хол', 'Приміщення: Хол'],
    [2, 2, undefined, undefined],
    [2, 12.5, 'Кухня', 'Room: Кухня'],
  ]);
  const rows = buildReviewedEstimate(candidates.map(row => ({ ...row, approved: true, customerRate: 10 })), 'customer');
  const exported = estimateRows(rows);
  assert.equal(exported[0].at(-1), 'Приміщення з PDF');
  assert.deepEqual(exported.slice(1).map(row => [row[0], row.at(-1)]), [
    ['Штукатурка', 'Кухня'], ['Ґрунтування', 'Кухня'], ['Фарбування', 'Хол'], ['Робота без прив’язки', ''],
  ]);
  assert.equal(rows.reduce((sum, row) => sum + row.amount, 0), 340);
  assert.equal(estimateMaterialRequirement({ ...candidates[0], approved: true },
    { name: 'Суміш', unit: 'кг', rate: '1', reserve: '' }).roomLabel, 'Кухня');
});

test('real PDF drawing coordinates preserve sparse optional dimensions without treating the adjacent price as width',()=>{
 const row=(y,cells)=>cells.map(([x,width,str])=>({str,width,transform:[1,0,0,1,x,y]}));
 const {candidates,references}=estimateCandidates([{page:7,rows:positionedRows([
  ...row(130,[[20,130,'Room: Utility room']]),
  ...row(110,[[20,60,'Description'],[130,66,'Calculation'],[300,65,'Length (mm)'],
   [420,60,'Width (cm)'],[535,63,'Height (m)'],[650,38,'Count'],[730,32,'Rate']]),
  ...row(90,[[20,70,'Wall panels'],[130,88,'Rectangle area'],[336,25,'2500'],[453,20,'80'],[665,12,'2'],[748,47,'91342']]),
  ...row(75,[[20,84,'Missing width'],[130,90,'Rectangle area'],[336,25,'2500'],[665,12,'2'],[748,47,'91343']]),
  ...row(60,[[20,130,'Conflicting width'],[130,90,'Rectangle area'],[336,25,'2500'],[440,42,'2 m'],[665,12,'2'],[748,47,'91344']]),
  ...row(45,[[20,150,'Orphan annotation 7 m2']]),
 ])},{page:8,lines:['Independent line 2 m²']}]);
 assert.deepEqual(candidates.map(({label,quantity,unit,page,roomLabel})=>({label,quantity,unit,page,roomLabel})),[
  {label:'Wall panels',quantity:4,unit:'м²',page:7,roomLabel:'Utility room'},
  {label:'Independent line',quantity:2,unit:'м²',page:8,roomLabel:undefined}
 ]);
 assert.equal(references.length,3);
 assert.match(references[0].source,/Missing width/);
 assert.match(references[2].source,/Orphan annotation/);
 const csv=estimateCsv(buildReviewedEstimate([{...candidates[0],approved:true}], 'customer'));
 assert.match(csv,/2500 mm × 80 cm/);
 assert.doesNotMatch(csv,/91342|91343|91344/);
});

test('printed totals and ambiguous split numbers stay as evidence rather than duplicate or shortened quantities', () => {
 const inputs=[
   'Фарбування 25 м²',
   'Усього за кімнатою: 25 м²',
   'Підсумок 25 м²',
   'Плитка 1 200 м²',
   'Захисне покриття | 1 250 м²',
   'Ґрунтовка CT 17 | 20 л',
 ];
 const {candidates,references}=estimateCandidates([{page:4,lines:inputs}]);
 assert.deepEqual(candidates.map(({label,quantity})=>[label,quantity]),
   [['Фарбування',25],['Ґрунтовка CT 17',20]]);
 assert.deepEqual(references.map(({page,source})=>[page,source]),inputs.slice(1,5).map(line=>[4,line]));
 const header='Назва | Вимір | Довжина, м | Ширина, м';
 const total=estimateCandidates([{page:5,lines:[header,'Разом | Площа прямокутника | 2 | 4']}]);
 assert.deepEqual(total.candidates,[]);
 assert.equal(total.references[0].page,5);
});

test('rotated drawing annotations remain reference-only and cannot fill a horizontal missing dimension', () => {
 const at=(str,x,y,width)=>({str,width,transform:[1,0,0,1,x,y]});
 const rotated=(str,x,y)=>({str,width:25,transform:[0,1,-1,0,x,y]});
 const rows=positionedRows([
   at('Description',10,150,50),at('Calculation',80,150,45),
   at('Length (mm)',160,150,60),at('Width (mm)',260,150,65),
   at('Unmeasured panel',10,130,56),at('Rectangle area',80,130,65),
   at('2000',176,130,25),rotated('800',280,130),
   at('Verified panel',10,110,56),at('Rectangle area',80,110,65),
   at('2000',176,110,25),at('800',280,110,25),
   rotated('Rotated label 99 м²',20,90),
 ]);
 const {candidates,references}=estimateCandidates([{page:12,rows}]);
 assert.deepEqual(candidates.map(({label,quantity})=>[label,quantity]),[['Verified panel',1.6]]);
 assert.ok(references.some(row=>row.page===12&&row.source==='800'));
 assert.ok(references.some(row=>row.page===12&&row.source==='Rotated label 99 м²'));
});

test('PDF review explains why evidence does not become a measured item',()=>{
  const {references}=estimateCandidates([{page:6,lines:['Разом 15 м²','Фарбування 1 200 м²']}]);
  assert.deepEqual(references.map(describeEstimateReference),[
   'С. 6 · Підсумок, а не окрема робота · Разом 15 м²',
   'С. 6 · Запис обсягу неоднозначний · Фарбування 1 200 м²',
  ]);
});

test('negative deductions, approximate measurements, and ranges never become positive estimate items',()=>{
 const lines=['Віднімання − 2 м²','Покриття ~3 м²','Оцінка до 200 м²','Плитка 1–2 м²','Точний обсяг | 25 м²'];
 const {candidates,references}=estimateCandidates([{page:9,lines}]);
 assert.deepEqual(candidates.map(({label,quantity})=>[label,quantity]),[['Точний обсяг',25]]);
 assert.deepEqual(references.map(({source,reason})=>[source,reason]),lines.slice(0,4).map(source=>[source,'number']));
});

test('a separate drawing block cannot inherit dimensions from a distant table header', () => {
  const at = (str, x, y, width) => ({ str, width, transform: [1, 0, 0, 1, x, y] });
  const header = y => [
    at('Description', 10, y, 60), at('Calculation', 100, y, 55),
    at('Length (m)', 190, y, 60), at('Width (m)', 280, y, 57),
  ];
  const measurement = (label, y, length, width) => [
    at(label, 10, y, 55), at('Rectangle area', 100, y, 68),
    at(length, 203, y, 11), at(width, 295, y, 11),
  ];
  const { candidates, references } = estimateCandidates([{ page: 7, rows: positionedRows([
    ...header(220),
    ...measurement('Confirmed A', 200, '2', '4'),
    ...measurement('Confirmed B', 178, '3', '4'),
    at('Drawing notes', 10, 146, 60),
    ...measurement('Unbound A', 106, '4', '5'),
    ...measurement('Unbound B', 88, '1', '7'),
    ...header(60),
    ...measurement('Confirmed C', 44, '2', '5'),
  ]) }]);
  assert.deepEqual(candidates.map(({label, quantity}) => [label, quantity]), [
    ['Confirmed A', 8], ['Confirmed B', 12], ['Confirmed C', 10],
  ]);
  assert.deepEqual(references.filter(({source}) => source.startsWith('Unbound '))
    .map(({page, source, reason}) => [page, source, reason]), [
    [7, 'Unbound A | Rectangle area | 4 | 5', 'geometry'],
    [7, 'Unbound B | Rectangle area | 1 | 7', 'geometry'],
  ]);
});

test('a contradictory drawing header cannot inherit a previous quantity column',()=>{
 const header='Description | Calculation | Length (m) | Width (m) | Qty | Notes';
 const ambiguous='Description | Calculation | Length (m) | Width (m) | Count | Quantity';
 const rejected='Uncertain panels | Rectangle area | 4 | 5 | 2 | 9';
 const {candidates,references}=estimateCandidates([{page:11,lines:[
   header,'Verified panels | Rectangle area | 2 | 3 | 2 | A',
   ambiguous,rejected,
   header,'Later verified panels | Rectangle area | 2 | 5 | 1 | B',
 ]}]);
 assert.deepEqual(candidates.map(({label,quantity})=>[label,quantity]),[
   ['Verified panels',12],['Later verified panels',10],
 ]);
 assert.ok(references.some(({page,source,reason})=>page===11&&source===ambiguous&&reason==='geometry'));
 assert.ok(references.some(({page,source,reason})=>page===11&&source===rejected&&reason==='geometry'));
});

test('explicit PDF totals for materials or work stay as evidence, not additional estimate lines',()=>{
 const lines=[
  'Фарбування | 20 м²','Всього робіт | 20 м²',
  'Ґрунтовка | 8 л','Усього матеріалів | 8 л',
  'Всего материалов | 8 л','Total materials | 8 л',
  'Total Station setup | 1 шт',
 ];
 const {candidates,references}=estimateCandidates([{page:12,lines}]);
 assert.deepEqual(candidates.map(({label,quantity})=>[label,quantity]),[
   ['Фарбування',20],['Ґрунтовка',8],['Total Station setup',1],
 ]);
 assert.deepEqual(references.map(({page,source,reason})=>[page,source,reason]),
   [lines[1],lines[3],lines[4],lines[5]].map(source=>[12,source,'total']));
});

test('PDF word and ellipsis ranges keep both numeric bounds as non-billable reference evidence',()=>{
 const lines=['Wall coating 12 to 18 m²','Площа стіни 12…18 м²',
  'Облицовка 12 ... 18 м²','Wall coat | 12 to 18 m²','Wall section No. 5 | 18 m²'];
 const {candidates,references}=estimateCandidates([{page:7,lines}]);
 assert.deepEqual(candidates.map(({label,quantity})=>[label,quantity]),[['Wall section No. 5',18]]);
 assert.deepEqual(references,lines.slice(0,4).map(source=>({page:7,source,reason:'number'})));
});

test('an unverified drawing row cannot carry a schedule into a detached block', () => {
  const at = (str, x, y, width) => ({ str, width, transform:[1,0,0,1,x,y] });
  const header = (y, unit='m') => [
    at('Description',10,y,60), at('Calculation',100,y,55),
    at('Length (' + unit + ')',190,y,59), at('Width (' + unit + ')',280,y,58),
  ];
  const measure = (label, y, length, width) => [
    at(label,10,y,65), at('Rectangle area',100,y,68),
    at(length,203,y,14), at(width,295,y,15),
  ];
  const rows=positionedRows([
    ...header(230),
    ...measure('Confirmed A',208,'2','4'),
    ...measure('Confirmed B',185,'3','4'),
    ...measure('Unverified size note',149,'4','—'),
    ...measure('Detached sketch',115,'8','7'),
    ...header(75,'mm'),
    ...measure('Confirmed C',51,'2000','5000'),
  ]);
  const {candidates,references}=estimateCandidates([{page:9,rows}]);
  assert.deepEqual(candidates.map(({page,label,quantity,unit})=>[page,label,quantity,unit]),[
    [9,'Confirmed A',8,'м²'], [9,'Confirmed B',12,'м²'], [9,'Confirmed C',10,'м²'],
  ]);
  assert.ok(references.some(({page,source,reason})=>page===9 && source.includes('Unverified size note') && reason==='geometry'));
  assert.ok(references.some(({page,source,reason})=>page===9 && source.includes('Detached sketch') && reason==='geometry'));
});

test('OCR comparison symbols and written minimums remain source evidence, not exact amounts', () => {
  const limits = ['Штукатурка ≤ 12 м²', 'Фарбування >= 18 м²', 'Рівняння≥10 м²',
    'Гідроізоляція не менше 6 м²', 'Paint at least 5 m2'];
  const lines = [...limits, 'Точний обсяг 9,5 м²'];
  const { candidates, references } = estimateCandidates([{ page: 7, lines }]);
  assert.deepEqual(candidates.map(({ label, quantity, unit }) => [label, quantity, unit]),
    [['Точний обсяг', 9.5, 'м²']]);
  assert.deepEqual(references, limits.map(source => ({ page: 7, source, reason: 'number' })));
});

test('Russian approximate quantities and upper bounds remain reference-only', () => {
  const lines = ['Шпаклёвка не более 12 м²', 'Покраска примерно 8 м²',
    'Подготовка приблизительно 6 м²', 'Грунтование около 4 м²', 'Облицовка 10 м²'];
  const { candidates, references } = estimateCandidates([{ page: 1, lines }]);
  assert.deepEqual(candidates.map(row => [row.label, row.quantity]), [['Облицовка', 10]]);
  assert.deepEqual(references.map(row => row.source), lines.slice(0, 4));
});

test('alternative PDF quantities do not become exact estimate lines', () => {
  const lines = ['Фарбування 12 або 18 м²', 'Покраска 12 или 18 м²', 'Painting 12 or 18 m²', 'Фарбування 10 м²'];
  const { candidates, references } = estimateCandidates([{ page: 3, lines }]);
  assert.deepEqual(candidates.map(({label,quantity})=>[label,quantity]), [['Фарбування',10]]);
  assert.deepEqual(references.map(({source,reason})=>[source,reason]),lines.slice(0,3).map(line=>[line,'number']));
});

test('explicit nonrectangular area stays as PDF evidence instead of multiplying its dimensions', () => {
  const lines = ['Площа трикутника | 4 м × 3 м',
    'Площадь треугольника | 4 м × 3 м', 'Area of triangle | 4 m × 3 m',
    'Площа стіни | 4 м × 3 м'];
  const { candidates, references } = estimateCandidates([{ page: 7, lines }]);
  assert.deepEqual(candidates.map(({label, quantity}) => [label, quantity]), [['Площа стіни', 12]]);
  assert.deepEqual(references.map(({page, source, reason}) => [page, source, reason]),
    lines.slice(0, 3).map(source => [7, source, 'geometry']));
});

test('reference-only PDF quantities keep their source page without becoming exact work', () => {
  const notes=['Площа оздоблення довідково 18 м²','Площадь отделки справочно 18 м²','Finish area reference only 18 m²'];
  const {candidates,references}=estimateCandidates([{page:2,lines:notes},{page:4,lines:['Площа оздоблення 18 м²']}]);
  assert.deepEqual(candidates.map(({page,quantity})=>[page,quantity]),[[4,18]]);
  assert.deepEqual(references.map(({page,source,reason})=>[page,source,reason]),notes.map(note=>[2,note,'number']));
});

test('PDF quantities whose decimal digits would be silently lost remain review evidence', () => {
  const uncertain='Painting 123456789012.12345 m2';
  const {candidates,references}=estimateCandidates([{page:7,lines:[uncertain,'Finishing 0.0000001 m2','Plaster 12.500 m2']}]);
  assert.deepEqual(candidates.map(row=>[row.label,row.quantity]),[['Finishing',0.0000001],['Plaster',12.5]]);
  assert.deepEqual(references.map(({page,source,reason})=>[page,source,reason]),[[7,uncertain,'number']]);
});

test('written negative PDF deductions do not become positive estimate rows', () => {
  const lines=['Фарбування мінус 6 м²','Покраска минус 4 м²','Painting minus 3 m2','Фарбування 5 м²'];
  const {candidates,references}=estimateCandidates([{page:7,lines}]);
  assert.deepEqual(candidates.map(row=>[row.label,row.quantity]),[['Фарбування',5]]);
  assert.deepEqual(references.map(row=>[row.page,row.source,row.reason]),lines.slice(0,3).map(source=>[7,source,'number']));
});

test('slash-separated free-text measurements stay evidence without changing explicit quantity columns', () => {
  const lines=['Painting 12 m2 / 2 m2','Облицювання 12 м² / 2 м','Ґрунтування 5 м²'];
  const {candidates,references}=estimateCandidates([
    {page:8,lines},
    {page:9,lines:['Назва | Unit | Quantity | Price','Trim 12 m2 / 2 m2 | м² | 7 | 20']}
  ]);
  assert.deepEqual(candidates.map(row=>[row.label,row.quantity]),[['Ґрунтування',5],['Trim 12 m2 / 2 m2',7]]);
  assert.deepEqual(references.map(row=>[row.page,row.source,row.reason]),
    lines.slice(0,2).map(source=>[8,source,'number']));
});

test('written rectangle dimensions yield an exact decimal area without intermediate float digits', () => {
  const { candidates, references } = estimateCandidates([{ page: 4, lines: [
    'Площа вставки | 10 см × 200 mm',
    'Площа малих деталей | 0,1 мм × 0,2 мм',
    'Площа без ширини | 20 см × ? см',
  ] }]);
  assert.deepEqual(candidates.map(row => [row.quantity, row.unit, row.basis.quantity]), [
    [0.02, 'м²', 0.02], [0.00000002, 'м²', 0.00000002],
  ]);
  assert.match(candidates[0].basis.description, /10 см × 200 mm/u);
  assert.deepEqual(references.map(row => row.source), ['Площа без ширини | 20 см × ? см']);
});

test('the Ukrainian Одиниця вим. header keeps the decimal quantity in its column', () => {
  const { candidates } = estimateCandidates([{ page: 2, lines: [
    'Опис роботи | Одиниця вим. | Кількість | Ціна | Сума',
    'Облицювання | м² | 12,75 | 150 | 1912,50',
    'Робота без кількості | м² | | 150 | 1912,50',
  ] }]);
  assert.deepEqual(candidates.map(({page,label,quantity,unit,basis}) => [page,label,quantity,unit,basis.description]), [
    [2,'Облицювання',12.75,'м²','Обсяг у PDF: 12,75 м²'],
  ]);
});

test('PDF preserves the exact app running-metre unit and original Ukrainian decimal evidence', () => {
  const { candidates } = estimateCandidates([{ page: 5, lines: [
    'Монтаж плінтуса | 12,75 м.п.',
    'Відрізок | 3 м',
    'Робота без кількості | м.п.',
  ] }]);
  assert.deepEqual(candidates.map(({ page, label, quantity, unit, basis }) => [page, label, quantity, unit, basis.description]), [
    [5, 'Монтаж плінтуса', 12.75, 'м.п.', 'Обсяг у PDF: 12,75 м.п.'],
    [5, 'Відрізок', 3, 'м', 'Обсяг у PDF: 3 м'],
  ]);
});

test('review and saved reopen disclose only genuinely rounded rectangular schedule area', () => {
  const { candidates } = estimateCandidates([{ page: 4, lines: [
    'Назва | Вимір | Довжина, мм | Ширина, мм',
    'Зразок A | площа прямокутника | 1,2345 | 1000',
    'Зразок B | площа прямокутника | 1,235 | 1000',
    'Зразок C | площа прямокутника | 1,2345' + '0'.repeat(128) + ' | 1000',
  ] }]);
  const [rounded, exact, oversized] = candidates;
  assert.equal(rounded.quantity, 0.001235);
  assert.equal(exact.quantity, 0.001235);
  assert.match(rounded.source, /1,2345 \| 1000/u);
  assert.match(rounded.basis.description, /1,2345 мм × 1000 мм .*округлено/u);
  assert.match(describeEstimateCandidateSource(rounded), /округлено до 6 знаків/u);
  assert.doesNotMatch(describeEstimateCandidateSource(exact), /округлено/u);
  assert.equal(oversized.quantity, rounded.quantity);
  assert.match(oversized.source, /1,23450{128} \| 1000/u);
  assert.doesNotMatch(describeEstimateCandidateSource(oversized), /округлено/u);
  const [saved] = normalizeEstimateImportRows([{ ...rounded, source: rounded.basis.description }]);
  assert.equal(saved.quantity, rounded.quantity);
  assert.equal(saved.basis.description, rounded.basis.description);
  assert.equal(describeEstimateCandidateSource(saved).match(/округлено/gu).length, 1);
  assert.doesNotMatch(describeEstimateCandidateSource({ ...saved, basis: undefined, source: 'Архівний запис' }), /округлено/u);
});

test('explicit piece unit in a rectangular schedule count header multiplies the exact quantity only once', () => {
  for (const count of ['Кількість, шт.', 'Qty (pcs)']) {
    const header = 'Назва | Вимір | Довжина, мм | Ширина, мм | ' + count;
    const { candidates, references } = estimateCandidates([{page:6,lines:[
      header, 'Панель | площа прямокутника | 1000 | 500 | 4',
      'Без кількості | площа прямокутника | 1000 | 500 | —',
    ]}]);
    assert.deepEqual(candidates.map(row=>[row.page,row.label,row.quantity,row.unit]),[[6,'Панель',2,'м²']]);
    assert.match(candidates[0].basis.description,/кількість 4/u);
    assert.ok(references.some(row=>row.source.includes('Без кількості')));
  }
});

test('explicit trapezoid without a second base stays geometry evidence, not a rectangle', () => {
  const uncertain = 'Площа трапеції | 4 м × 3 м';
  const { candidates, references } = estimateCandidates([{ page: 3, lines: [
    uncertain,
    'Площа прямокутника | 4 м × 3 м',
  ] }]);
  assert.deepEqual(references, [{ page: 3, source: uncertain, reason: 'geometry' }]);
  assert.deepEqual(candidates.map(row => [row.label, row.quantity, row.unit]), [
    ['Площа прямокутника', 12, 'м²'],
  ]);
});

test('explicit ellipse dimensions stay page-scoped geometry evidence instead of a rectangle', () => {
  const lines = ['Area of ellipse | 4 m × 3 m', 'Площа еліпса | 4 м × 3 м',
    'Площадь эллипса | 4 м × 3 м', 'Area of rectangle | 4 m × 3 m'];
  const { candidates, references } = estimateCandidates([{ page: 4, lines }]);
  assert.deepEqual(references, lines.slice(0, 3).map(source => ({ page: 4, source, reason: 'geometry' })));
  assert.deepEqual(candidates.map(({ label, quantity, unit }) => [label, quantity, unit]),
    [['Area of rectangle', 12, 'м²']]);
});
