import { readDrawingScheduleHeader, readDrawingScheduleRow } from './drawing-schedule.js';

const number = '[0-9]+(?:[.,][0-9]+)?';
const unit = '(?:м²|м³|м2|м3|м|m²|m³|m2|m3|m|шт\\.?|pcs|кг|kg|т|л|l)';
const quantityRow = new RegExp('^(.+?)\\s+(?:[|;]\\s*)?(' + number + ')\\s*(' + unit + ')$', 'iu');
const rectangleRow = new RegExp('^(.+?)\\s*[|;]\\s*(' + number + ')\\s*(м|m|см|cm|мм|mm)\\s*[×xх]\\s*(' + number + ')\\s*(м|m|см|cm|мм|mm)$', 'iu');
const dimension = new RegExp('(?:^|\\s)' + number + '\\s*(?:мм|mm|см|cm|м|m)(?=\\s|$|[×xх])', 'iu');

const decimal = value => Number(value.replace(',', '.'));
const meters = (value, unit) => decimal(value) / ({ мм: 1000, mm: 1000, см: 100, cm: 100 }[unit.toLowerCase()] ?? 1);
const finitePositive = value => Number.isFinite(value) && value > 0;

export function positionedLines(items) {
  const blocks = [];
  for (const item of items) {
    const text = item.str?.trim();
    if (!text || !item.transform) continue;
    const [, , , , x, y] = item.transform;
    if (Number.isFinite(x) && Number.isFinite(y)) {
      blocks.push({ x, y, text, end: x + (item.width ?? 0) });
    }
  }
  blocks.sort((left, right) => right.y - left.y || left.x - right.x);
  const rows = [];
  let row;
  for (const block of blocks) {
    if (!row || row.y - block.y >= 2) {
      row = { y: block.y, blocks: [] };
      rows.push(row);
    }
    row.blocks.push(block);
  }
  return rows.map(row => row.blocks.sort((a, b) => a.x - b.x).map((block, index, ordered) => (
    index > 0 ? (block.x - ordered[index - 1].end > 18 ? ' | ' : ' ') + block.text : block.text
  )).join(''));
}

const exactUnit = new RegExp('^' + unit + '$', 'iu');
const exactQuantity = new RegExp('^' + number + '$', 'u');
const columnNames = {
  label: /^(назва|найменування|опис роботи|description|item|name)$/iu,
  unit: /^(од|од вим|одиниця|одиниця виміру|unit|uom)$/iu,
  quantity: /^(обсяг|кількість|кільк|qty|quantity)$/iu
};

function estimateColumns(columns) {
  const normalized = columns.map(value => value.replace(/[.]+/g, ' ').trim().replace(/\s+/g, ' '));
  const positions = Object.fromEntries(Object.entries(columnNames).map(([key, pattern]) => {
    const matches = normalized.flatMap((value, index) => pattern.test(value) ? [index] : []);
    return [key, matches.length === 1 ? matches[0] : -1];
  }));
  return Object.values(positions).every(index => index >= 0) ? { ...positions, count: columns.length } : null;
}

function tableQuantity(columns, layout) {
  if (!layout || columns.length !== layout.count) return null;
  const label = columns[layout.label];
  const rawQuantity = columns[layout.quantity];
  const rawUnit = columns[layout.unit];
  return exactQuantity.test(rawQuantity) && exactUnit.test(rawUnit) ? [null, label, rawQuantity, rawUnit] : null;
}

export function estimateCandidates(pages) {
  const candidates = [];
  const references = [];
  for (const { page, lines } of pages) {
    let layout = null;
    let drawing = null;
    for (const source of lines) {
      const line = source.trim().replace(/\s+/g, ' ');
      const columns = line.split(/\s*[|;]\s*/);
      const drawingHeader = columns.length >= 4 ? readDrawingScheduleHeader(columns) : null;
      if (drawingHeader) {
        drawing = drawingHeader;
        layout = null;
        continue;
      }
      const header = columns.length >= 3 ? estimateColumns(columns) : null;
      if (header) {
        layout = header;
        drawing = null;
        continue;
      }
      if (drawing && columns.length === drawing.totalColumns) {
        const value = readDrawingScheduleRow(columns, drawing);
        if (value) candidates.push({ page, source, kind: 'work', ...value });
        else references.push({ page, source });
        continue;
      }
      const rect = rectangleRow.exec(line);
      const match = tableQuantity(columns, layout) ??
        (layout && columns.length === layout.count ? null : quantityRow.exec(line.replace(/\s*\|\s*/g, ' ')));
      const rectangle = rect && /^(площа|area)(?=\s|:)/iu.test(rect[1]);
      const label = (rectangle ? rect[1] : match?.[1])?.trim();
      const quantity = rectangle
        ? meters(rect[2], rect[3]) * meters(rect[4], rect[5])
        : match ? decimal(match[2]) : null;
      if (label && finitePositive(quantity) && /\p{L}/u.test(label) &&
          (rectangle || !dimension.test(label))) {
        const candidateUnit = rectangle ? 'м²' : match[3].toLowerCase().replace(/[mм]2/gu, 'м²').replace(/[mм]3/gu, 'м³');
        candidates.push({ page, source, label, quantity, unit: candidateUnit, kind: /^(матеріал|material)\s*:/iu.test(label) ? 'material' : 'work' });
      } else if (dimension.test(line) || /(?:[×xх]\s*\d|(?:специфікація|specification|поз\.))/iu.test(line)) {
        references.push({ page, source });
      }
    }
  }
  return { candidates, references };
}

export function buildReviewedEstimate(candidates, audience) {
  if (!['worker', 'customer'].includes(audience)) throw new Error('Невідомий тип кошторису.');
  const rateName = audience === 'worker' ? 'workerRate' : 'customerRate';
  return candidates.filter(row => row.approved && (audience === 'customer' || row.kind !== 'material')).map(row => {
    const label = row.label.trim();
    const unit = row.unit.trim();
    const quantity = Number(row.quantity);
    const enteredRate = row[rateName];
    const rate = enteredRate === '' || enteredRate == null ? null : Number(enteredRate);
    if (!label || !unit || !finitePositive(quantity) || (rate !== null && (!Number.isFinite(rate) || rate < 0))) {
      throw new Error('Перевірте назву, обсяг, одиницю та розцінку погодженого рядка.');
    }
    const amount = rate === null ? null : Math.round(quantity * rate * 100) / 100;
    if (amount !== null && !Number.isFinite(amount)) throw new Error('Сума поза допустимим діапазоном.');
    return { label, unit, quantity, rate, amount, page: row.page, kind: row.kind };
  });
}

export function estimateCsv(rows) {
  const cell = value => {
    const raw = value == null ? '' : String(value);
    const text = typeof value === 'string' && /^[\s\uFEFF]*[=+\-@\t\r\n]/u.test(raw) ? "'" + raw : raw;
    return '"' + text.replaceAll('"', '""') + '"';
  };
  return '\ufeff' + estimateRows(rows).map(row => row.map(cell).join(';')).join('\r\n');
}

export function estimateRows(rows) {
  const header = ['Позиція', 'Одиниця', 'Обсяг', 'Розцінка', 'Сума', 'Сторінка'];
  return [header, ...rows.map(row => [row.label, row.unit, row.quantity, row.rate, row.amount, row.page])];
}

export function estimateMaterialRequirement(work, input) {
  const name = input.name?.trim();
  const unit = input.unit?.trim();
  const basis = Number(work?.quantity);
  const rate = Number(input.rate);
  const reserve = input.reserve === '' ? 0 : Number(input.reserve);
  if (!work?.approved || work.kind === 'material' || !work.label?.trim() || !work.unit?.trim() ||
      !finitePositive(basis) || !finitePositive(rate) || !name || !unit ||
      !Number.isFinite(reserve) || reserve < 0 || reserve > 1000) {
    throw new Error('Виберіть погоджену роботу та вкажіть норму, одиницю і запас матеріалу.');
  }
  const quantity = Math.round(basis * rate * (1 + reserve / 100) * 1e6) / 1e6;
  if (!finitePositive(quantity) || quantity > 1e12) throw new Error('Потреба в матеріалі поза допустимим діапазоном.');
  return {
    label: name, unit, quantity, kind: 'material', approved: false, page: null, workerRate: '', customerRate: '',
    source: work.label + ' · ' + basis + ' ' + work.unit + ' × ' + rate + ' ' + unit + '/' + work.unit +
      (reserve ? ' · запас ' + reserve + ' %' : '')
  };
}
