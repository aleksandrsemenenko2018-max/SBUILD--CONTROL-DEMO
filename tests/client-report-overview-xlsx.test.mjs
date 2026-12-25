import assert from 'node:assert/strict';
import test from 'node:test';
import { clientReportOverviewXlsx } from '../modules/client-report-overview-xlsx.js';

test('client workbook overview separates units and known charges without inventing work prices or adding plans to totals', () => {
  const works = ['шт.', 'м³', 'м.п.', 'м²', 'кг'].map((unit,i) => ({
    description:'Робота ' + i, quantity:'2.5', unit, subtotal:i===4 ? null : 1234, worker_rate:9999,
  }));
  const report = {
    project:'Синтетичний об’єкт', period:{start:'2026-12-14',end:'2026-12-20'}, financialBalance:[],
    charges:[{kind:'material', description:'Матеріал А', quantity:'2', unit:'кг', unitPriceCents:400, subtotal:800}],
    groups:[['Кімната',works]], knownTotal:4936, unpricedCount:1, publishedTotal:5736,
    purchasePlan:[{description:'Окремий план',quantity:'10',unit:'л',subtotal:99999}],
  };
  assert.throws(()=>clientReportOverviewXlsx(report),/Чернетка/);
  works[4].subtotal=0;
  report.unpricedCount=0;
  const { name,rows } = clientReportOverviewXlsx(report,'uk');
  assert.equal(name,'Огляд звіту');
  const row = label => rows.find(cells => cells[0]===label);
  for (let i=0;i<4;i++) {
    assert.equal(row('Робота ' + i)[2+i],2.5);
    assert.equal(row('Робота ' + i)[8],'');
    assert.equal(row('Робота ' + i)[9],12.34);
  }
  assert.deepEqual(row('Робота 4').slice(6),[2.5,'кг','',0]);
  assert.deepEqual(row('Матеріал А').slice(6),[2,'кг',4,8]);
  assert.equal(row('Разом до оплати')[9],57.36);
  assert.ok(rows.indexOf(row('Разом до оплати')) < rows.indexOf(row('Окремий план')));
  assert.deepEqual(row('Окремий план').slice(6),[10,'л']);
  assert.doesNotMatch(JSON.stringify(rows), /9999/);
  const english = clientReportOverviewXlsx(report,'en');
  assert.equal(english.name,'Report overview');
  assert.ok(english.rows.some(cells => cells.includes('Unit price, UAH')));
  const russian = clientReportOverviewXlsx(report,'ru');
  assert.equal(russian.name,'Обзор отчёта');
  assert.ok(russian.rows.some(cells => cells.includes('Цена за единицу, UAH')));
});
