const percent = new Intl.NumberFormat('uk-UA', { style: 'percent', maximumFractionDigits: 1 });
const quantity = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 6 });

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
  const lines = document.createElement('ul');
  for (const row of rows) {
    const line = document.createElement('li');
    const planned = readQuantity(row.planned_quantity);
    const approved = readQuantity(row.approved_quantity);
    const unit = String(row.unit ?? '').trim();
    const name = String(row.description ?? '');
    if (planned === null || approved === null || !unit) {
      line.textContent = name + ' · Обсяг недоступний';
    } else if (planned === 0) {
      line.textContent = name + ' · Факт ' + quantity.format(approved) + ' ' + unit + ' · Без планового обсягу';
    } else {
      const total = totals.get(unit) ?? { approved: 0, planned: 0 };
      total.approved += approved;
      total.planned += planned;
      totals.set(unit, total);
      line.textContent = name + ' · ' + approved + '/' + planned + ' ' + unit + ' · ' + percent.format(approved / planned);
      if (approved > planned) {
        line.textContent += ' · ПЕРЕВИЩЕННЯ +' + quantity.format(approved - planned);
        line.style.color = '#ff9d8c';
      }
    }
    lines.append(line);
  }

  for (const [unit, total] of totals) {
    const summary = document.createElement('p');
    summary.textContent = 'Разом (' + unit + ') · ' + quantity.format(total.approved) + '/' +
      quantity.format(total.planned) + ' · ' + percent.format(total.approved / total.planned);
    output.append(summary);
  }
  output.append(lines);
}
