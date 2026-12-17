import { canonicalEstimateUnit } from './pdf-estimate.js';

export const maxEstimateCsvBytes = 2 * 1024 * 1024;
const maxRecords = 1000;
const headings = {
  label: /^(позиція|найменування|назва|item|name|description)$/iu,
  unit: /^(одиниця|одиниця виміру|од\s*вим|unit|uom)$/iu,
  quantity: /^(обсяг|кількість|qty|quantity)$/iu,
  kind: /^(тип|type|kind)$/iu,
  roomLabel: /^приміщення з PDF$/iu
};

function csvRecords(text, delimiter) {
  const records = [];
  let record = [];
  let value = '';
  let quoted = false;
  let closed = false;

  const appendField = () => {
    if (record.length >= 32) throw new Error('У CSV забагато стовпців.');
    record.push(value);
    value = '';
    closed = false;
  };
  const appendRecord = () => {
    appendField();
    if (record.some(field => field.trim())) {
      if (records.length >= maxRecords + 1) throw new Error('CSV підтримує до 1000 позицій.');
      records.push(record);
    }
    record = [];
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { value += '"'; i++; }
      else if (ch === '"') { quoted = false; closed = true; }
      else value += ch;
    } else if (ch === delimiter) appendField();
    else if (ch === '\n') appendRecord();
    else if (ch === '"' && !value && !closed) quoted = true;
    else {
      if (closed || ch === '"') throw new Error('Порушено правила лапок у CSV.');
      value += ch;
    }
    if (value.length > 4000) throw new Error('Комірка CSV задовга.');
  }
  if (quoted) throw new Error('У CSV є незакриті лапки.');
  if (value || record.length || closed) appendRecord();
  return records;
}

function columnMap(header) {
  const columns = header.map(name => name.trim().replaceAll('.', ''));
  const mapping = Object.fromEntries(Object.entries(headings).map(([name, pattern]) => {
    const matches = columns.flatMap((column, index) => pattern.test(column) ? [index] : []);
    return [name, matches.length === 1 ? matches[0] : matches.length ? -2 : -1];
  }));
  return ['label', 'unit', 'quantity'].every(name => mapping[name] >= 0) && mapping.kind !== -2 && mapping.roomLabel !== -2 ? mapping : null;
}

export function readEstimateCsv(source) {
  if (typeof source !== 'string' || source.length > maxEstimateCsvBytes) throw new Error('Оберіть CSV до 2 МБ.');
  const text = source.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n');
  let records;
  let mapping;
  let syntaxError;
  for (const delimiter of [';', ',']) {
    try {
      const parsed = csvRecords(text, delimiter);
      const columns = columnMap(parsed[0] || []);
      if (columns) { records = parsed; mapping = columns; break; }
    } catch (error) { syntaxError ??= error; }
  }
  if (!mapping) throw syntaxError ?? new Error('У CSV потрібні окремі стовпці назви, одиниці та обсягу.');
  return reviewEstimateRecords(records.map((cells, index) => ({ cells, position: index + 1 })), mapping, 'CSV');
}

export function readEstimateWorksheet(records) {
  const mapping = columnMap(records[0]?.cells || []);
  if (!mapping) throw new Error('У першому заповненому рядку XLSX потрібні стовпці назви, одиниці та обсягу.');
  return reviewEstimateRecords(records, mapping, 'XLSX');
}

// Compare decimal coefficients, not floating-point arithmetic. Source fields accept
// plain decimals only; Number's serialization can use an exponent for small inputs.
function decimalIdentity(value) {
  const [mantissa, exponent = '0'] = value.replace(',', '.').toLowerCase().split('e');
  const [whole, fraction = ''] = mantissa.split('.');
  const coefficient = (whole + fraction).replace(/^0+/u, '');
  const significant = coefficient.replace(/0+$/u, '');
  return significant + 'e' + (Number(exponent) - fraction.length + coefficient.length - significant.length);
}

function reviewEstimateRecords(records, mapping, format) {
  const rows = [];
  const issues = [];
  const kindValues = new Map([['робота', 'work'], ['work', 'work'], ['матеріал', 'material'], ['material', 'material']]);
  records.slice(1).forEach(({ cells: record, position }) => {
    const label = record[mapping.label]?.trim();
    const rawUnit = record[mapping.unit]?.trim();
    const rawQuantity = record[mapping.quantity]?.trim();
    const rawKind = record[mapping.kind]?.trim().toLowerCase() || '';
    const roomCell = record[mapping.roomLabel] ?? '';
    const roomLabel = roomCell.trim();
    const quantity = /^\d+(?:[.,]\d+)?$/u.test(rawQuantity ?? '') ? Number(rawQuantity.replace(',', '.')) : NaN;
    if ((format === 'CSV' && record.length !== records[0].cells.length) || !label || label.length > 120 || !rawUnit || rawUnit.length > 24 || /[\x00-\x1F\x7F]/u.test(rawUnit) ||
      !Number.isFinite(quantity) || quantity <= 0 || quantity > 1e12 || decimalIdentity(rawQuantity) !== decimalIdentity(String(quantity)) || (rawKind && !kindValues.has(rawKind))
        || (roomLabel && ([...roomLabel].length > 120 || /[\u0000-\u001F\u007F-\u009F]/u.test(roomCell)))) {
      issues.push(position);
      return;
    }
    const unit = canonicalEstimateUnit(rawUnit);
    const basis = { label, quantity, unit, description: 'Запис ' + format + ' №' + position + ': ' + rawQuantity + ' ' + rawUnit };
    rows.push({ label, quantity, unit, kind: kindValues.get(rawKind) ?? '', approved: false, page: null,
      workerRate: '', customerRate: '', source: basis.description, basis, ...(roomLabel ? { roomLabel } : {}) });
  });
  return { rows, issues };
}
