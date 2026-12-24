const rectanglePerimeter = {
  count: 2, unit: 'м', calculate: ([length, width]) => (length + width) * 2,
  evidence: ([length, width]) => '2 × (' + length + ' + ' + width + ')',
};
const measurements = {
  'площа прямокутника': { count: 2, unit: 'м²', calculate: ([length, width]) => length * width },
  'rectangle area': { count: 2, unit: 'м²', calculate: ([length, width]) => length * width },
  'периметр прямокутника': rectanglePerimeter,
  'rectangle perimeter': rectanglePerimeter,
  'об’єм паралелепіпеда': { count: 3, unit: 'м³', calculate: ([length, width, height]) => length * width * height },
  'rectangular volume': { count: 3, unit: 'м³', calculate: ([length, width, height]) => length * width * height },
};
const divisor = { м: 1, m: 1, см: 100, cm: 100, мм: 1000, mm: 1000 };
const lengthUnit = '(мм|mm|см|cm|м|m)';
const dimensionValue = new RegExp('^(\\d+(?:[.,]\\d+)?)\\s*' + lengthUnit + '?$', 'iu');
const dimensions = ['довжина|length', 'ширина|width', 'висота|height|глибина|depth']
  .map(name => new RegExp('^(?:' + name + ')(?:\\s*(?:,\\s*' + lengthUnit + '|\\(' + lengthUnit + '\\)))?$', 'iu'));

export function readDrawingScheduleHeader(columns) {
  const normalized = columns.map(cell => cell.toLowerCase().trim());
  const find = pattern => {
    const matches = normalized.flatMap((cell, index) => pattern.test(cell) ? [index] : []);
    return matches.length === 1 ? matches[0] : -1;
  };
  const labelTitle = /^(назва|найменування|опис роботи|description|item|name)$/u;
  const measureTitle = /^(вимір|розрахунок|measure|calculation)$/u;
  if (!normalized.some(cell => labelTitle.test(cell)) || !normalized.some(cell => measureTitle.test(cell))) return null;
  const label = find(labelTitle);
  const measure = find(measureTitle);
  const countTitle = /^(?:кількість|кільк[.]?|к-сть[.]?|к-ть[.]?|count|qty[.]?|quantity)(?:\s*(?:,\s*(?:шт\.?|pcs\.?)|\((?:шт\.?|pcs\.?)\)))?$/u;
  // An explicitly qualified count is not an absent count column. Reject
  // unsupported units rather than silently applying the default multiplier of one.
  const countLikeTitle = /^(?:кількість|кільк[.]?|к-сть[.]?|к-ть[.]?|count|qty[.]?|quantity)(?=$|[\s,\(])/u;
  const countColumns = normalized.filter(cell => countLikeTitle.test(cell));
  if (label < 0 || measure < 0 || countColumns.length > 1 ||
      countColumns.some(cell => !countTitle.test(cell))) return { ambiguous: true };
  const count = find(countTitle);
  const sizes = dimensions.map(pattern => {
    const column = find(pattern);
    if (column < 0) return null;
    const property = pattern.exec(normalized[column]);
    return { column, unit: property[1] || property[2] };
  });
  return { label, measure, count, sizes, header: columns.join(' | '), totalColumns: columns.length };
}

const normalizeMeasure = value => typeof value === 'string' ? value.trim().toLowerCase().replace(/['ʼ]/g, '’') : '';

export function isDrawingScheduleMeasure(value) {
  return Object.hasOwn(measurements, normalizeMeasure(value));
}

export function readDrawingScheduleRow(columns, layout) {
  if (columns.length !== layout.totalColumns) return null;
  const label = columns[layout.label];
  const name = normalizeMeasure(columns[layout.measure]);
  if (!Object.hasOwn(measurements, name) || !/\p{L}/u.test(label)) return null;
  const measure = measurements[name];
  const countText = layout.count < 0 ? '1' : columns[layout.count];
  if (!/^\d+$/u.test(countText)) return null;
  const count = Number(countText);
  if (!Number.isSafeInteger(count) || count <= 0) return null;
  const lengths = [];
  const sourceLengths = [];
  let exactAreaFactor = BigInt(count);
  let exactAreaScale = 0;
  let exactAreaSupported = measure.unit === 'м²';
  for (const size of layout.sizes.slice(0, measure.count)) {
    if (!size) return null;
    const value = dimensionValue.exec(columns[size.column]);
    const cellUnit = value?.[2]?.toLowerCase();
    const unit = cellUnit || size.unit;
    if (!value || !unit || cellUnit && size.unit && divisor[cellUnit] !== divisor[size.unit]) return null;
    const meters = Number(value[1].replace(',', '.')) / divisor[unit];
    if (!Number.isFinite(meters) || meters <= 0) return null;
    lengths.push(meters);
    sourceLengths.push(value[1] + ' ' + (value[2] || unit));
    if (exactAreaSupported && value[1].length > 25) exactAreaSupported = false;
    if (exactAreaSupported) {
      const [whole, fraction = ''] = value[1].split(/[.,]/u);
      if (whole.length + fraction.length > 24) {
        exactAreaSupported = false;
        continue;
      }
      exactAreaFactor *= BigInt(whole + fraction);
      exactAreaScale += fraction.length + (divisor[unit] === 1000 ? 3 : divisor[unit] === 100 ? 2 : 0);
    }
  }
  const quantity = Math.round(measure.calculate(lengths) * count * 1e6) / 1e6;
  if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1e12) return null;
  const roundedArea = exactAreaSupported && exactAreaScale > 6 &&
    exactAreaFactor % (10n ** BigInt(exactAreaScale - 6)) !== 0n;
  return { label, quantity, unit: measure.unit, calculation: layout.header,
    ...(roundedArea ? { roundedArea: true } : {}),
    operands: (measure.evidence?.(sourceLengths) ?? sourceLengths.join(' × ')) + (layout.count >= 0 ? ' · кількість ' + countText : '') };
}
