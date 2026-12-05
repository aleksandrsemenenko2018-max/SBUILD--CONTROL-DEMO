import { parseLedgerAmount } from './project-finance-ledger.js';

const percentScale = 10_000n;
const scaledHundredPercent = 100n * percentScale;

function requiredText(value, label, maximumLength) {
  const cleaned = typeof value === 'string' ? value.trim() : '';
  if (!cleaned || [...cleaned].length > maximumLength) {
    throw new Error(`Вкажіть ${label} до ${maximumLength} символів.`);
  }
  return cleaned;
}

function cents(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (/^0{1,13}(?:[.,]0{1,2})?$/.test(text)) return 0;
  return parseLedgerAmount(text);
}

function parseRate(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  const match = /^(\d{1,4})(?:[.,](\d{1,4}))?$/.exec(text);
  if (!match) throw new Error('Вкажіть ставку у відсотках із точністю до чотирьох знаків після коми.');
  const whole = BigInt(match[1]);
  const fraction = match[2] || '';
  return {
    scaled: whole * percentScale + BigInt(fraction.padEnd(4, '0')),
    normalized: fraction ? whole.toString() + '.' + fraction : whole.toString(),
  };
}

/**
 * Calculates a non-posting money scenario. The amount and accounting direction
 * represent only inputs supplied by the user and remain subject to director approval.
 */
export function previewFinanceAdjustment(input) {
  const {
    kind, direction, method, basisDescription, sourceReference,
    basisAmount, ratePercent, fixedAmount,
  } = input ?? {};
  if (!['tax', 'withholding', 'compensation'].includes(kind)) throw new Error('Оберіть податок, утримання або компенсацію.');
  if (!['cost_increase', 'cost_decrease'].includes(direction)) {
    throw new Error('Оберіть, як правило впливає на витрати.');
  }
  if (!['percentage', 'fixed'].includes(method)) throw new Error('Оберіть спосіб розрахунку.');

  const basis = requiredText(basisDescription, 'підставу або базу розрахунку', 240);
  const source = requiredText(sourceReference, 'посилання або реквізити документа', 240);
  let basisCents = null;
  let suppliedRate = null;
  let amountCents;
  if (method === 'percentage') {
    basisCents = cents(basisAmount);
    const rate = parseRate(ratePercent);
    suppliedRate = rate.normalized;
    const numerator = BigInt(basisCents) * rate.scaled;
    const rounded = (numerator + scaledHundredPercent / 2n) / scaledHundredPercent;
    if (rounded > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new Error('Результат поза допустимим діапазоном.');
    }
    amountCents = Number(rounded);
  } else {
    amountCents = cents(fixedAmount);
  }

  return {
    state: 'draft', requiresDirectorApproval: true,
    kind, direction, method,
    basisDescription: basis, sourceReference: source,
    basisCents, ratePercent: suppliedRate, amountCents,
    costImpactCents: direction === 'cost_decrease' && amountCents > 0 ? -amountCents : amountCents,
  };
}
