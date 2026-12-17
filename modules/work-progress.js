const percent = new Intl.NumberFormat('uk-UA', { style: 'percent', maximumFractionDigits: 1 });
const quantity = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 6 });
const complete = percent.format(1);

function decimal(value) {
  // Number has already been checked finite and nonnegative. Its decimal
  // representation lets us sum quantities without binary rounding drift.
  const [mantissa, exponent = '0'] = value.toString().split('e');
  const [whole, fraction = ''] = mantissa.split('.');
  return { units: BigInt(whole + fraction), scale: fraction.length - Number(exponent) };
}

function addDecimal(a, b, subtract = false) {
  const scale = Math.max(a.scale,b.scale);
  const left = a.units * (10n ** BigInt(scale - a.scale));
  const right = b.units * (10n ** BigInt(scale - b.scale));
  return { units: subtract ? left - right : left + right, scale };
}

function completion(approved, planned, delta) {
  if (delta === 0n) return complete;
  const label = percent.format(approved / planned);
  return label === complete ? (delta < 0n ? '<' : '>') + complete : label;
}

function readQuantity(value) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export function renderWorkProgress(output, rows) {
  output.replaceChildren();
  if (!rows.length) {
    output.textContent = 'Кошторисні позиції відсутні. Зіставлення відбувається за зоною, точною назвою та одиницею виміру.';
    return;
  }

  const totals = new Map();
  const incomplete = new Set();
  let unknownUnit = false;
  const lines = document.createElement('ul');
  for (const row of rows) {
    const line = document.createElement('li');
    const planned = readQuantity(row.planned_quantity);
    const approved = readQuantity(row.approved_quantity);
    const unit = String(row.unit ?? '').trim();
    const name = String(row.description ?? '');
    if (planned === null || approved === null || !unit) {
      line.textContent = name + ' · Обсяг недоступний';
      if (planned !== 0) {
        if (unit) incomplete.add(unit);
        else unknownUnit = true;
      }
    } else if (planned === 0) {
      line.textContent = name + ' · Факт ' + quantity.format(approved) + ' ' + unit + ' · Без планового обсягу';
    } else {
      const delta = addDecimal(decimal(approved),decimal(planned),true);
      const total = totals.get(unit) ?? { approved: 0, planned: 0, delta: decimal(0) };
      total.approved += approved;
      total.planned += planned;
      total.delta = addDecimal(total.delta,delta);
      totals.set(unit, total);
      line.textContent = name + ' · ' + approved + '/' + planned + ' ' + unit + ' · ' + completion(approved,planned,delta.units);
      if (delta.units > 0n) {
        line.textContent += ' · ПЕРЕВИЩЕННЯ +' + quantity.format(approved - planned);
        line.style.color = '#ff9d8c';
      }
    }
    lines.append(line);
  }

  if (unknownUnit) {
    const warning = document.createElement('p');
    warning.textContent = 'Підсумки недоступні: не підтверджено одиницю виміру однієї з позицій.';
    output.append(warning);
  }
  for (const unit of new Set([...totals.keys(), ...incomplete])) {
    const summary = document.createElement('p');
    const total = totals.get(unit);
    const value = unknownUnit || incomplete.has(unit) ? 'Підсумок недоступний: не всі обсяги підтверджено.'
      : quantity.format(total.approved) + '/' + quantity.format(total.planned) + ' · ' + completion(total.approved,total.planned,total.delta.units);
    summary.textContent = 'Разом (' + unit + ') · ' + value;
    output.append(summary);
  }
  output.append(lines);
}
