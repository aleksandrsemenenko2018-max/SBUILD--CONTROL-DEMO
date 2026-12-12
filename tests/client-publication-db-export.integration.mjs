import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildPublishedClientReport, clientReportCsv, clientReportXlsxRows } from '../modules/client-report.js';
import { workbookParts } from '../modules/spreadsheet.js';

const { start, end, lines } = JSON.parse(readFileSync(0, 'utf8'));
assert.equal(lines.length, 1);
const report = buildPublishedClientReport('Synthetic wall', { start, end }, lines, []);
assert.equal(report.knownTotal, 1250000);
const csv = clientReportCsv(report);
assert.equal(csv.split('Wall finishing').length, 2);
assert.match(csv, /Wall finishing.*100.*[mм]².*12500\.00/);
const sheet = workbookParts(clientReportXlsxRows(report))['xl/worksheets/sheet1.xml'];
assert.equal(sheet.split('Wall finishing').length, 2);
assert.match(sheet, /<c r="I2"><v>12500<\/v><\/c>/);
assert.doesNotMatch(JSON.stringify(lines), /worker_rate|client_rate|worker_id|margin/);
console.log('PostgreSQL publication exported one 100 m² row at the exact amount in CSV and XLSX.');
