const labels = /^(SUBTOTAL|ПІДСУМОК БЕЗ ПДВ|TOTAL DUE|TOTAL|ДО СПЛАТИ|УСЬОГО|ВСЬОГО|VAT|ПДВ)(?:\s*[:=]\s*|\s+)(.*)$/iu;
const amount = /^(\d{1,9})[.,](\d{2})\s*(UAH|EUR|USD|PLN|ГРН\.?)$/iu;

function field(label) {
  if (label === 'VAT' || label === 'ПДВ') return 'tax';
  if (label === 'SUBTOTAL' || label === 'ПІДСУМОК БЕЗ ПДВ') return 'subtotal';
  return 'total';
}

export function recognizeReceiptAmounts(text) {
  const candidates = {};
  const conflicts = new Set();
  for (const line of String(text ?? '').slice(0, 131072).split(/\r?\n/)) {
    const labeled = labels.exec(line.trim());
    if (!labeled) continue;
    const key = field(labeled[1].toUpperCase());
    const value = amount.exec(labeled[2].trim());
    if (!value) {
      conflicts.add(key);
      continue;
    }
    const currency = value[3].toUpperCase().startsWith('ГРН') ? 'UAH' : value[3].toUpperCase();
    const minor = Number(value[1]) * 100 + Number(value[2]);
    const previous = candidates[key];
    if (previous && (previous.currency !== currency || previous.minor !== minor)) conflicts.add(key);
    else candidates[key] = { currency, minor };
  }
  for (const key of conflicts) delete candidates[key];
  const { subtotal, tax, total } = candidates;
  const currencies = new Set(Object.values(candidates).map(item => item.currency));
  if (currencies.size > 1) conflicts.add('currency');
  if (subtotal && tax && total && currencies.size === 1 && subtotal.minor + tax.minor !== total.minor) {
    conflicts.add('arithmetic');
  }
  if (!total) conflicts.add('total');
  return { status: 'review_required', candidates, issues: [...conflicts] };
}
