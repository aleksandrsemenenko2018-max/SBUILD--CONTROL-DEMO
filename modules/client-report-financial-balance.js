import { ledgerTotals } from './project-finance-ledger.js';

const fields = ['charged_cents', 'paid_cents', 'advance_cents', 'refunded_cents'];

const categories = Object.freeze([
  ['charges', 'Нараховано замовнику', 'ledgerCharges'],
  ['payments', 'Оплати від замовника', 'ledgerPayments'],
  ['advances', 'Аванси від замовника', 'ledgerAdvances'],
  ['refunds', 'Повернено замовнику', 'ledgerRefunds'],
  ['balance', 'Залишок за фінансовим журналом', 'ledgerBalance']
]);
const labelKeys = new Map(categories.map(([,label,key]) => [label,key]));
export function clientFinancialBalanceLabelKey(label) {
  return labelKeys.get(label);
}

export function clientFinancialBalanceRows(value) {
  if (value == null) return [];
  if (typeof value !== 'object' || fields.some(field =>
    typeof value[field] !== 'string' || !/^\d{1,16}$/.test(value[field]))) {
    throw new Error('Некоректний фінансовий баланс звіту.');
  }
  const totals = ledgerTotals(value);
  return categories.map(([field, label]) => {
    const cents = totals[field];
    const amount = Number(cents);
    if (!Number.isSafeInteger(amount)) throw new Error('Фінансовий баланс перевищує допустимий діапазон.');
    return { label, cents: amount };
  });
}
