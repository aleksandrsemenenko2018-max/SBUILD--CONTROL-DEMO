import { ledgerTotals } from './project-finance-ledger.js';

const fields = ['charged_cents', 'paid_cents', 'advance_cents', 'refunded_cents'];

export function clientFinancialBalanceRows(value) {
  if (value == null) return [];
  if (typeof value !== 'object' || fields.some(field =>
    typeof value[field] !== 'string' || !/^\d{1,16}$/.test(value[field]))) {
    throw new Error('Некоректний фінансовий баланс звіту.');
  }
  const { charges, payments, advances, refunds, balance } = ledgerTotals(value);
  return [
    ['Нараховано замовнику', charges],
    ['Оплати від замовника', payments],
    ['Аванси від замовника', advances],
    ['Повернено замовнику', refunds],
    ['Залишок за фінансовим журналом', balance]
  ].map(([label, cents]) => {
    const amount = Number(cents);
    if (!Number.isSafeInteger(amount)) throw new Error('Фінансовий баланс перевищує допустимий діапазон.');
    return { label, cents: amount };
  });
}
