import { parseLedgerAmount } from './project-finance-ledger.js';

export const clientChargeLabels = new Map([
  ['material', 'Матеріали'],
  ['other', 'Додаткові послуги та витрати']
]);

function materialDetails(row) {
  const { unit, quantity, unitPriceCents } = row;
  if ([unit, quantity, unitPriceCents].every(value => value == null)) return {};
  const match = /^(\d{1,9})(?:[.,](\d{1,3}))?$/.exec(String(quantity));
  if (row.kind !== 'material' || typeof unit !== 'string' || !unit.trim() ||
      [...unit].length > 24 || !match || !Number.isSafeInteger(unitPriceCents) ||
      unitPriceCents <= 0 || unitPriceCents > 100000000000000) {
    throw new Error('Вкажіть одиницю, кількість і ціну матеріалу.');
  }
  const thousandths = BigInt(match[1]) * 1000n + BigInt((match[2] ?? '').padEnd(3, '0'));
  if (thousandths <= 0n || thousandths > 100000000000n) throw new Error('Некоректна кількість матеріалу.');
  return { unit: unit.trim(), quantity: String(Number(thousandths) / 1000), unitPriceCents,
    subtotal: Number((thousandths * BigInt(unitPriceCents) + 500n) / 1000n) };
}

export function chargeLines(charges, period) {
  if (!Array.isArray(charges)) throw new Error('Некоректні додаткові позиції звіту.');
  let total = 0;
  const lines = charges.map(row => {
    const { date, kind, description, subtotal } = row ?? {};
    const instant = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
      ? new Date(date + 'T00:00:00Z') : null;
    if (!instant || Number.isNaN(instant.getTime()) || instant.toISOString().slice(0, 10) !== date ||
        date < period.start || date > period.end || !clientChargeLabels.has(kind) ||
        typeof description !== 'string' || !description.trim() || [...description].length > 200 ||
        !Number.isSafeInteger(subtotal) || subtotal < 1 || subtotal > 100000000000000) {
      throw new Error('Некоректна додаткова позиція звіту.');
    }
    const detail = materialDetails(row);
    if (detail.subtotal !== undefined && detail.subtotal !== subtotal) {
      throw new Error('Сума матеріалу не збігається з кількістю та ціною.');
    }
    total += subtotal;
    return { date, kind, description, subtotal, ...detail };
  });
  if (!Number.isSafeInteger(total)) throw new Error('Сума додаткових позицій перевищує допустимий діапазон.');
  return { charges: lines, chargeTotal: total };
}

export function reportChargeInput(form, projectId, period) {
  const kind = form.get('kind');
  const detail = kind === 'material' && ['unit', 'quantity', 'unitPrice'].some(field => form.get(field)?.trim()) ? materialDetails({
    kind, unit: form.get('unit'), quantity: form.get('quantity'),
    unitPriceCents: parseLedgerAmount(form.get('unitPrice'))
  }) : {};
  const charge = chargeLines([{
    date: form.get('date'), kind, description: form.get('description').trim(),
    subtotal: detail.subtotal ?? parseLedgerAmount(form.get('amount')), ...detail
  }], period).charges[0];
  if (!form.has('approved')) throw new Error('Підтвердьте, що позиція погоджена для звіту замовнику.');
  return { project_id: projectId, charge_date: charge.date, kind: charge.kind,
    description: charge.description, amount_cents: charge.subtotal,
    ...(detail.unit ? { unit: detail.unit, quantity: detail.quantity, unit_price_cents: detail.unitPriceCents } : {}) };
}
