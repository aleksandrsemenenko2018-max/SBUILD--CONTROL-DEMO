import assert from 'node:assert/strict';
import { test } from 'node:test';
import { workbookParts } from '../modules/spreadsheet.js';

test('writes numeric values, empty cells and literal XML-safe text for Excel', () => {
  const sheet = workbookParts([['<note>', 4.5, null, '=EXAMPLE()', 'plan\0text']])['xl/worksheets/sheet1.xml'];
  assert.match(sheet, /<c r="A1" t="inlineStr"><is><t xml:space="preserve">&lt;note&gt;<\/t>/);
  assert.match(sheet, /<c r="B1"><v>4\.5<\/v><\/c><c r="C1"\/>/);
  assert.match(sheet, /<c r="D1" t="inlineStr">.*=EXAMPLE\(\)/);
  assert.match(sheet, /plantext/);
  assert.doesNotMatch(sheet, /<f>|\0/);
});

test('preserves five Cyrillic report positions with numeric quantities and exact cents', async () => {
  const { buildClientReport, clientReportXlsxRows } = await import('../modules/client-report.js');
  const period = { start: '2026-11-23', end: '2026-11-29' };
  const lines = [
    ['Штукатурка стін', 24.5, 'м²', 15.32, '375.34'],
    ['Ґрунтування', 1, 'м²', 12.01, '12.01'],
    ['Кладка перегородок', 2, 'м²', 40.17, '80.34'],
    ['Монтаж профілю', 3, 'м', 8.99, '26.97'],
    ['Укладання плитки', 4, 'м²', 17.95, '71.8'],
  ];
  const report = buildClientReport('Будинок', period,
    lines.map(([description, quantity, unit, client_rate], index) => ({
      id: String(index + 1), status: 'owner_approved', zone_id: 'one',
      work_date: '2026-11-' + (23 + index), description, quantity, unit, client_rate,
    })),
    [{ id: 'one', name: 'Перший поверх' }]);
  const sheet = workbookParts(clientReportXlsxRows(report))['xl/worksheets/sheet1.xml'];
  const cell = (column, row) => new RegExp('<c r="' + column + row + '"([^>]*?)>(.*?)</c>').exec(sheet);
  for (const [index, [description, quantity, unit, , cost]] of lines.entries()) {
    const position = index + 2;
    const [, descriptionAttributes, descriptionContent] = cell('F', position);
    const [, quantityAttributes, quantityContent] = cell('G', position);
    const [, , unitContent] = cell('H', position);
    const [, costAttributes, costContent] = cell('I', position);
    // Under Excel's General format, inline text aligns left and numeric cells align right.
    assert.equal(descriptionAttributes, ' t="inlineStr"');
    assert.equal(descriptionContent, '<is><t xml:space="preserve">' + description + '</t></is>');
    assert.equal(unitContent, '<is><t xml:space="preserve">' + unit + '</t></is>');
    assert.equal(quantityAttributes, '');
    assert.equal(quantityContent, '<v>' + quantity + '</v>');
    assert.equal(costAttributes, '');
    assert.equal(costContent, '<v>' + cost + '</v>');
  }
  const [, dateAttributes, dateContent] = cell('E', 2);
  assert.equal(dateAttributes, ' t="inlineStr"');
  assert.equal(dateContent, '<is><t xml:space="preserve">2026-11-23</t></is>');
  assert.equal(cell('J', 7)[2], '<f>ROUND(SUM(I2:I6),2)</f><v>566.46</v>');
  assert.equal(cell('J', 8)[2], '<f>ROUND(SUM(I2:I7),2)</f><v>566.46</v>');
  assert.doesNotMatch(sheet, / t="d"/);
});
