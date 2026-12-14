import { parseMoney } from './multicurrency.js';

function amount(cents) {
  return (cents / 100n) + '.' + String(cents % 100n).padStart(2, '0') + ' грн';
}

export function materialBudgetStatus(spent, budget) {
  if (budget == null) return { text: 'Ліміт витрат не встановлено', level: 'none' };
  const actual = parseMoney(String(spent ?? 0), 'UAH').minor;
  const limit = parseMoney(String(budget), 'UAH').minor;
  if (actual < 0n || limit < 0n) throw new Error('Invalid budget amounts');
  const summary = 'Ліміт: ' + amount(limit) + ' · Факт: ' + amount(actual);
  if (actual > limit) {
    return { text: summary + ' · Перевитрата ' + amount(actual - limit), level: 'over' };
  }
  const balance = 'Залишок ' + amount(limit - actual);
  if (limit > 0n && actual * 10n >= limit * 9n) {
    return { text: summary + ' · Досягнуто 90% ліміту · ' + balance, level: 'near' };
  }
  return { text: summary + ' · ' + balance, level: 'normal' };
}
