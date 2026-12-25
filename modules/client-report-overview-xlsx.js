import {requireFinalReport} from './financial-readiness.js';
import { translateAppText } from './app-language.js';
import { clientFinancialBalanceLabelKey } from './client-report-financial-balance.js';

const captions = {
  uk: ['Огляд звіту', 'Опис', 'Кількість', 'Одиниця', 'Ціна за одиницю, UAH', 'Сума, UAH', 'Зона', 'Плановані витрати (не включені до суми звіту)', 'Дата'],
  ru: ['Обзор отчёта', 'Описание', 'Количество', 'Единица', 'Цена за единицу, UAH', 'Сумма, UAH', 'Зона', 'Планируемые расходы (не включены в сумму отчёта)', 'Дата'],
  en: ['Report overview', 'Description', 'Quantity', 'Unit', 'Unit price, UAH', 'Amount, UAH', 'Zone', 'Planned expenses (not included in the report total)', 'Date'],
};

const unitIndexes = new Map([
  ['шт', 2], ['м³', 3], ['м3', 3], ['m³', 3], ['m3', 3],
  ['мп', 4], ['м²', 5], ['м2', 5], ['m²', 5], ['m2', 5],
]);

const money = cents => Number.isSafeInteger(cents) ? cents / 100 : '';
const quantity = value => {
  if (value === undefined || value === null || value === '') return '';
  const decimal = String(value).trim();
  return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/iu.test(decimal) &&
    Number.isFinite(Number(decimal)) ? Number(decimal) : value;
};

// Overview only: the existing detailed export keeps its rows and formulas.
export function clientReportOverviewXlsx(report, locale = 'uk') {
  requireFinalReport(report);
  const [name, description, qty, unit, price, amount, zone, planned, date] = captions[locale] ?? captions.uk;
  const t = (key, params) => translateAppText(locale, 'clientPrint.' + key, params);
  const rows = [[t(report.customPeriod ? 'period' : 'week')], [report.project],
    [report.period.start, report.period.end]];
  const cell = (label, cents) => [label, '', '', '', '', '', '', '', '', money(cents)];
  const section = title => rows.push([], [title]);
  if (report.financialBalance?.length) {
    section(t('ledgerHeading', { date: report.period.end }));
    for (const entry of report.financialBalance) {
      const key = clientFinancialBalanceLabelKey(entry.label);
      rows.push(cell(key ? t(key) : entry.label, entry.cents));
    }
  }
  const charges = report.charges ?? [];
  for (const [title, entries] of [
    ['materials', charges.filter(entry => entry.kind === 'material')],
    ['extras', charges.filter(entry => entry.kind !== 'material')],
  ]) {
    if (!entries.length) continue;
    section(t(title));
    rows.push([description, date, '', '', '', '', qty, unit, price, amount]);
    for (const entry of entries) {
      rows.push([entry.description, entry.date, '', '', '', '', quantity(entry.quantity), entry.unit ?? '',
        money(entry.unitPriceCents), money(entry.subtotal)]);
    }
  }
  if (report.groups.length) {
    section(t('work'));
    rows.push([description, zone, 'шт', 'м³', 'м.п.', 'м²', qty, unit, price, amount]);
    for (const [label, entries] of report.groups) {
      for (const entry of entries) {
        const index = unitIndexes.get(entry.unit.toLowerCase().replace(/[.\s]/g, ''));
        const cells = [entry.description, label, '', '', '', '', '', '', '', money(entry.subtotal)];
        if (index === undefined) {
          cells[6] = quantity(entry.quantity);
          cells[7] = entry.unit;
        } else {
          cells[index] = quantity(entry.quantity);
        }
        rows.push(cells);
      }
    }
    rows.push(cell(t(report.unpricedCount ? 'workSubtotalPriced' : 'workSubtotal'), report.knownTotal));
  }
  if (Number.isSafeInteger(report.publishedTotal) && charges.length) {
    rows.push(cell(t('totalPayable'), report.publishedTotal));
  }
  if (report.purchasePlan?.length) {
    section(planned);
    rows.push([description, '', '', '', '', '', qty, unit]);
    for (const entry of report.purchasePlan) {
      rows.push([entry.description, entry.planned_on ?? '', '', '', '', '', quantity(entry.quantity), entry.unit]);
    }
  }
  return { name, rows };
}
