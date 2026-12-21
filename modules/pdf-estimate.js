import { plainCellNumber } from './spreadsheet.js';
import { isDrawingScheduleMeasure, readDrawingScheduleHeader, readDrawingScheduleRow } from './drawing-schedule.js';

const number = '[0-9]+(?:[.,][0-9]+)?';
const unit = '(?:м\\.п\\.|м²|м³|м2|м3|м|m²|m³|m2|m3|m|шт\\.?|pcs|кг|kg|т|t|л|l)';
const quantityRow = new RegExp('^(.+?)\\s+(?:[|;]\\s*)?(' + number + ')\\s*(' + unit + ')$', 'iu');
const rectangleRow = new RegExp('^(.+?)\\s*[|;]\\s*(' + number + ')\\s*(м|m|см|cm|мм|mm)\\s*[×xх]\\s*(' + number + ')\\s*(м|m|см|cm|мм|mm)$', 'iu');
const dimension = new RegExp('(?:^|\\s)' + number + '\\s*(?:мм|mm|см|cm|м|m)(?=\\s|$|[×xх])', 'iu');

const decimal = value => Number(value.replace(',', '.'));
export function decimalIdentity(value) {
  const [mantissa, exponent = '0'] = value.replace(',', '.').toLowerCase().split('e');
  const [whole, fraction = ''] = mantissa.split('.');
  const coefficient = (whole + fraction).replace(/^0+/u, '');
  const significant = coefficient.replace(/0+$/u, '');
  return significant + 'e' + (Number(exponent) - fraction.length + coefficient.length - significant.length);
}

function rectangleArea(first, firstUnit, second, secondUnit) {
  // Combine the written decimal dimensions before converting to Number.
  // Intermediate floating-point unit conversion can invent digits in the review row.
  const scaled = (value, unit) => {
    const [whole, fraction = ''] = value.split(/[.,]/u);
    const unitScale = ({ мм: 3, mm: 3, см: 2, cm: 2 })[unit.toLowerCase()] ?? 0;
    return { factor: BigInt(whole + fraction), scale: fraction.length + unitScale };
  };
  const left = scaled(first, firstUnit);
  const right = scaled(second, secondUnit);
  return Number((left.factor * right.factor) + 'e-' + (left.scale + right.scale));
}
const finitePositive = value => Number.isFinite(value) && value > 0;
const maxPositionedRowGap = 48;

const canonicalUnits = new Map([
  ['м.п.', 'м.п.'], ['m', 'м'], ['m²', 'м²'], ['m2', 'м²'], ['м2', 'м²'],
  ['m³', 'м³'], ['m3', 'м³'], ['м3', 'м³'],
  ['kg', 'кг'], ['t', 'т'], ['l', 'л'], ['pcs', 'шт.'], ['шт', 'шт.']
]);

export function canonicalEstimateUnit(value) {
  const raw = value.trim();
  const normalized = raw.toLowerCase();
  return canonicalUnits.get(normalized) ??
    (['м', 'м²', 'м³', 'кг', 'т', 'л', 'шт.'].includes(normalized) ? normalized : raw);
}

function sourceBasis(label, quantity, unit, description) {
  return { label, quantity, unit, description };
}

function reviewedBasis(row, label, quantity, unit) {
  if (!row.basis) return 'Ручне введення';
  const changed = row.basis.label !== label || row.basis.quantity !== quantity || row.basis.unit !== unit;
  return (changed ? 'Скориговано під час перевірки. ' : '') + row.basis.description;
}

export function positionedRows(items) {
  const blocks = [];
  const orientationReferences = [];
  for (const item of items) {
    const text = item.str?.trim();
    if (!text || !item.transform) continue;
    const [a, b, c, d, x, y] = item.transform;
    if (Number.isFinite(x) && Number.isFinite(y)) {
      const upright = [a,b,c,d].every(Number.isFinite) && a > 0 && d > 0
        && Math.abs(b) <= a * 0.02 && Math.abs(c) <= d * 0.02 && item.dir !== 'ttb';
      // A vertical or rotated drawing dimension belongs to its own axis.
      // Do not drop the evidence, but do not put it into a horizontal table cell.
      if (!upright) {
        orientationReferences.push({ y, source:text, orientationReference:true });
        continue;
      }
      const width = Number.isFinite(item.width) && item.width > 0 ? item.width : 0;
      blocks.push({ x, y, text, end: x + width });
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
  const positioned = rows.map(({ y, blocks }) => {
    blocks.sort((left, right) => left.x - right.x);
    const cells = [];
    let cell;
    for (const block of blocks) {
      if (!cell || block.x - cell.end > 18) {
        cell = { x: block.x, end: block.end, text: block.text };
        cells.push(cell);
      } else {
        cell.end = Math.max(cell.end, block.end);
        cell.text += ' ' + block.text;
      }
    }
    return { y, blocks, cells, source: cells.map(cell => cell.text).join(' | ') };
  });
  return [...positioned,...orientationReferences].sort((left,right)=>right.y-left.y);
}

export function positionedLines(items) {
  return positionedRows(items).map(row => row.source);
}

const exactUnit = new RegExp('^' + unit + '$', 'iu');
const exactQuantity = new RegExp('^' + number + '$', 'u');
const columnNames = {
  label: /^(назва|найменування|опис роботи|description|item|name)$/iu,
  unit: /^(од|од вим|одиниця|одиниця вим|одиниця виміру|unit|uom)$/iu,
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

const aggregateLabel = /^(?:total|subtotal|grand total|sum|разом|усього|всього|підсумок|проміжний підсумок|всего|итого)(?:\s+(?:робіт|матеріалів|работ|материалов|work|materials))?(?:\s*[:–—]\s*.*|\s+(?:за|по|for)\s+.+)?$/iu;
const labelledQuantity = new RegExp('^(.+?)\\s*[|;]\\s*(' + number + ')\\s*(' + unit + ')$', 'iu');
const trailingNumericToken = /(?:^|\s)\d[\d.,]*$/u;
const qualifiedQuantity = new RegExp(
  '(?:^|[\\s|;])(?:[+−–—±≈~\\-]\\s*|(?:приблизно|близько|мінус|минус|minus|довідково|справочно|reference only|примерно|приблизительно|около|до|від|не більше|about|approx\\.?|up to)\\s+|' +
  number + '(?:\\s*(?:[−–—-]|…|[.]{3})\\s*|\\s+(?:to|or|або|или)\\s+))' + number + '\\s*' + unit + '$','iu');

// OCR can emit either a Unicode operator or its ASCII equivalent, with no space.
const comparisonQuantity = new RegExp(
  '(?:[<>]=?\\s*|[≤≥]\\s*|(?:^|[\\s|;])(?:не менше|не менее|не более|at least|at most|no less than|no more than)\\s+)' +
  number + '\\s*' + unit + '$', 'iu');

// An explicit nonrectangular shape is not a rectangle even when two
// measures are printed; they may be a base/height or bounding dimensions.
const nonrectangularArea = /(?:^|[^\p{L}])(?:трикутн\p{L}*|треугольн\p{L}*|трапец\p{L}*|triangle|triangular|ellipse|еліпс(?:а|у)?|эллипс(?:а|у)?)(?!\p{L})/iu;

const competingQuantities = new RegExp(
  number + '\\s*' + unit + '\\s*/\\s*' + number + '\\s*' + unit + '$', 'iu');

function positionedTableCells(row, layout) {
  const cells = Array.from({ length: layout.spatialColumnCount }, () => []);
  for (const block of row.blocks) {
    const index = layout.boundaries.findIndex(boundary => block.x < boundary);
    if (index < 0 || block.end > layout.boundaries[index]) return null;
    cells[index].push(block);
  }

  return cells;
}

function spatialQuantity(row, layout) {
  const cells=positionedTableCells(row,layout);
  if(!cells)return null;
  // Counts and unit symbols must land close to their own title. A price in an
  // otherwise empty row cannot shift into quantity merely by being next in order.
  for (const index of [layout.unit, layout.quantity]) {
    const title = layout.cells[index];
    if (!cells[index].length || cells[index].some(cell => cell.end < title.x - 6 || cell.x > title.end + 12)) {
      return null;
    }
  }
  return tableQuantity(cells.map(items => items.map(item => item.text).join(' ')), layout);
}

function withTablePositions(row, header) {
  if (!header || row.cells.length < 3 || row.cells.length > 24) return null;
  const boundaries = row.cells.slice(1).map((cell, index) =>
    cell.x - Math.min(14, (cell.x - row.cells[index].end) / 2));
  boundaries.push(Infinity);
  return { ...header, spatialColumnCount: row.cells.length, cells: row.cells, boundaries, y: row.y, source: row.source };
}

function spatialLayout(row) {
  return withTablePositions(row, estimateColumns(row.cells.map(cell => cell.text)));
}

function explicitRoomHeading(line) {
  const match = /^(?:приміщення|кімната|room):\s+([^|;]{1,120})$/iu.exec(line);
  const name = match?.[1]?.trim();
  return name && /\p{L}|[0-9]/u.test(name) ? name : null;
}

const roundedAreaNote = ' (площу округлено до 6 знаків після коми)';

export function estimateCandidates(pages) {
  const candidates = [];
  const references = [];
  for (const { page, lines, rows } of pages) {
    let layout = null;
    let coordinates = null;
    let drawing = null;
    let room;
    for (const row of rows ?? lines.map(source => ({ source }))) {
      const { source } = row;
      if (row.orientationReference) {
        references.push({page,source,reason:'orientation'});
        continue;
      }
      const line = source.trim().replace(/\s+/g, ' ');
      const roomLabel = explicitRoomHeading(line);
      if (roomLabel) {
        room = { roomLabel, roomSource: source };
        layout = coordinates = drawing = null;
        continue;
      }
      const columns = line.split(/\s*[|;]\s*/);
      const drawingHeader = columns.length >= 4 ? readDrawingScheduleHeader(columns) : null;
      if (drawingHeader) {
        // An ambiguous new schedule is a boundary, not a row in the previous schedule.
        drawing = drawingHeader.ambiguous ? null : row.blocks ? withTablePositions(row, drawingHeader) : drawingHeader;
        layout = null;
        coordinates = null;
        if (!drawing) references.push({ page, source, reason: 'geometry' });
        continue;
      }
      const spatialHeader = row.blocks ? spatialLayout(row) : null;
      const header = spatialHeader ?? (columns.length >= 3 ? estimateColumns(columns) : null);
      if (header) {
        coordinates = spatialHeader;
        layout = coordinates ? null : header;
        drawing = null;
        continue;
      }
      if (coordinates && coordinates.y - row.y > maxPositionedRowGap) coordinates = null;
      if (drawing?.boundaries && drawing.y - row.y > maxPositionedRowGap) drawing = null;
      if (drawing) {
        // Resolve by the physical columns, not by the number of nonempty cells:
        // a rectangle needs no height, and a price must never shift into a missing dimension.
        const cells = drawing.boundaries && row.blocks ? positionedTableCells(row, drawing) : null;
        const drawingColumns = drawing.boundaries
          ? cells?.map(parts => parts.map(part => part.text).join(' ')) : columns;
        const evidence = drawing.header + ' · ' + source;
        let dimensionIssue;
        const value = drawingColumns && readDrawingScheduleRow(drawingColumns, drawing, (axis, issue) => {
          dimensionIssue = { axis, issue };
        });
        if (value && !aggregateLabel.test(value.label)) {
          // Only a complete, accepted geometry row can extend the schedule.
          // A missing operand or subtotal must not bridge to an unbound block.
          if (drawing.boundaries) drawing.y = row.y;
          const { operands, roundedArea, ...result } = value;
          const basis = sourceBasis(result.label, result.quantity, result.unit, 'Розрахунок за розмірами PDF: ' + operands + (roundedArea ? roundedAreaNote : ''));
          candidates.push({ page, source: evidence, kind: 'work', ...result, basis, ...room });
        } else references.push({ page, source: evidence, reason:value ? 'total' : 'geometry',
          ...(dimensionIssue && { dimensionIssue }) });
        continue;
      }

      if (!coordinates && !layout && columns.length >= 4 && columns.slice(1).some(isDrawingScheduleMeasure)) {
        references.push({ page, source, reason: 'geometry' });
        continue;
      }
      const tableMatch = coordinates ? spatialQuantity(row, coordinates) : tableQuantity(columns, layout);
      const freeMatch = coordinates || (layout && columns.length === layout.count)
        ? null : labelledQuantity.exec(line) ?? quantityRow.exec(line.replace(/\s*\|\s*/g, ' '));
      // A naked amount like "1 200 м²" must not silently become 200 м².
      // A real product ID may end in digits, but then a delimiter or declared
      // quantity column is needed to keep its amount unambiguous.
      const ambiguousNumber = !!freeMatch && trailingNumericToken.test(freeMatch[1].trim()) &&
        !labelledQuantity.test(line);
      const qualified = !tableMatch && (qualifiedQuantity.test(line) || comparisonQuantity.test(line) || competingQuantities.test(line));
      const match = tableMatch ?? (ambiguousNumber || qualified ? null : freeMatch);
      const rect = coordinates ? null : rectangleRow.exec(line);
      const nonrectangular = rect && nonrectangularArea.test(rect[1]);
      const rectangle = rect && !nonrectangular && /^(площа|area)(?=\s|:)/iu.test(rect[1]);
      const label = (rectangle ? rect[1] : match?.[1])?.trim();
      const quantity = rectangle
        ? rectangleArea(rect[2], rect[3], rect[4], rect[5])
        : match ? decimal(match[2]) : null;
      const inexactQuantity = Boolean(match && !rectangle &&
        (!finitePositive(quantity) || decimalIdentity(match[2]) !== decimalIdentity(String(quantity))));
      const evidence = coordinates ? coordinates.source + ' · ' + source : source;
      if (!inexactQuantity && label && finitePositive(quantity) && /\p{L}/u.test(label) &&
          !aggregateLabel.test(label) && (rectangle || !dimension.test(label))) {
        const candidateUnit = rectangle ? 'м²' : canonicalEstimateUnit(match[3]);
        const description = rectangle
          ? 'Розрахунок площі за розмірами PDF: ' + rect[2] + ' ' + rect[3] + ' × ' + rect[4] + ' ' + rect[5]
          : 'Обсяг у PDF: ' + match[2] + ' ' + match[3];
        const basis = sourceBasis(label, quantity, candidateUnit, description);
        candidates.push({ page, source: evidence, label, quantity, unit: candidateUnit, basis, ...room,
          kind: /^(матеріал|material)\s*:/iu.test(label) ? 'material' : 'work' });
      } else if (coordinates || ambiguousNumber || qualified || inexactQuantity || (label && aggregateLabel.test(label)) || dimension.test(line) || /(?:[×xх]\s*\d|(?:специфікація|specification|поз\.))/iu.test(line)) {
        const reason = ambiguousNumber || qualified || inexactQuantity ? 'number' : label && aggregateLabel.test(label) ? 'total' : nonrectangular ? 'geometry' : null;
        references.push({ page, source: evidence, ...(reason ? {reason} : {}) });
      }
      if (coordinates) coordinates.y = row.y;
    }
  }
  return { candidates, references };
}

const referenceReason=Object.freeze({
  orientation:'Позначка повернута відносно таблиці',
  total:'Підсумок, а не окрема робота',
  geometry:'Не підтверджено потрібні розміри чи одиниці',
  number:'Запис обсягу неоднозначний',
});

export function describeEstimateReference({page,source,reason,dimensionIssue}) {
  if (dimensionIssue) {
    const field = ['довжина', 'ширина', 'висота або глибина'][dimensionIssue.axis];
    const issue = dimensionIssue.issue === 'missing' ? 'Не вказано розмір' : 'Одиниці суперечать заголовку';
    return 'С. ' + page + ' · ' + issue + ' (' + field + ') · ' + source;
  }
  return 'С. ' + page + ' · ' + (Object.hasOwn(referenceReason,reason) ? referenceReason[reason] + ' · ' : '') + source;
}

export function describeEstimateCandidateSource(row) {
  if (!row.page) return row.source || 'Введено вручну';
  const previewNote = row.basis?.description?.endsWith(roundedAreaNote) &&
    !row.source?.endsWith(roundedAreaNote) ? ' · ' + roundedAreaNote.trim().slice(1,-1) : '';
  return 'С. ' + row.page + ' · ' + row.source + (row.calculation ? ' · Колонки: ' + row.calculation : '') + previewNote;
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
    if (!['work', 'material'].includes(row.kind) || !label || !unit || !finitePositive(quantity) || (rate !== null && (!Number.isFinite(rate) || rate < 0))) {
      throw new Error('Перевірте назву, обсяг, одиницю та розцінку погодженого рядка.');
    }
    const amount = rate === null ? null : Math.round(quantity * rate * 100) / 100;
    if (amount !== null && !Number.isFinite(amount)) throw new Error('Сума поза допустимим діапазоном.');
    return { label, unit, quantity, rate, amount, page: row.page, kind: row.kind,
      basis: reviewedBasis(row, label, quantity, unit),
      ...(row.roomLabel ? { roomLabel: row.roomLabel, roomSource: row.roomSource } : {}) };
  });
}

export function estimateCsv(rows) {
  const cell = value => {
    const raw = value == null ? '' : typeof value === 'number' && Number.isFinite(value) ? plainCellNumber(value) : String(value);
    const text = typeof value === 'string' && /^[\s\uFEFF]*[=+\-@\t\r\n]/u.test(raw) ? "'" + raw : raw;
    return '"' + text.replaceAll('"', '""') + '"';
  };
  return '\ufeff' + estimateRows(rows).map(row => row.map(cell).join(';')).join('\r\n');
}

export function estimateRows(rows) {
  const header = ['Позиція', 'Одиниця', 'Обсяг', 'Розцінка', 'Сума', 'Сторінка', 'Підстава обсягу', 'Тип'];
  const separateRooms = rows.some(row => row.roomLabel);
  if (separateRooms) header.push('Приміщення з PDF');
  const groups = new Map();
  for (const row of rows) {
    const room = row.roomLabel ?? '';
    if (!groups.has(room)) groups.set(room, []);
    groups.get(room).push(row);
  }
  const ordered = separateRooms ? [...groups.values()].flat() : rows;
  return [header, ...ordered.map(row => [row.label, row.unit, row.quantity, row.rate, row.amount, row.page,
    row.basis, row.kind === 'material' ? 'Матеріал' : 'Робота', ...(separateRooms ? [row.roomLabel ?? ''] : [])])];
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
    label: name, unit, quantity, kind: 'material', approved: false,
    page: Number.isSafeInteger(work.page) && work.page > 0 ? work.page : null, workerRate: '', customerRate: '',
    basis: sourceBasis(name, quantity, unit, 'Розрахунок потреби за погодженим обсягом роботи'),
    ...(work.roomLabel ? { roomLabel: work.roomLabel, roomSource: work.roomSource } : {}),
    source: work.label + ' · ' + basis + ' ' + work.unit + ' × ' + rate + ' ' + unit + '/' + work.unit +
      (reserve ? ' · запас ' + reserve + ' %' : '')
  };
}
