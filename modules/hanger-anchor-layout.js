import { studSpans } from './partition-frame-takeoff.js';
import { roundUpQuantity } from './material-request-draft.js';

function axis(length, start, endOffset, maximumGap) {
  const end = length - endOffset;
  if (end < start) throw new Error('Сума крайових відступів перевищує розмір ділянки.');
  const span = end - start;
  const gaps = span ? studSpans(span, maximumGap) : 0;
  return { start, end, positions: gaps + 1, gap: gaps ? span / gaps : 0 };
}

export function hangerAnchorLayout({
  width, length, leftOffset, rightOffset, startOffset, endOffset, maxRowGap, maxHangerGap,
  anchorsPerHanger, reserve = 0,
}) {
  if (![width, length, maxRowGap, maxHangerGap, anchorsPerHanger]
      .every(value => Number.isSafeInteger(value) && value > 0) ||
      ![leftOffset, rightOffset, startOffset, endOffset].every(value => Number.isSafeInteger(value) && value >= 0) ||
      !Number.isFinite(reserve) || reserve < 0) {
    throw new Error('Введіть розміри, крок і відступи в цілих міліметрах та цілу кількість анкерів.');
  }

  const rows = axis(width, leftOffset, rightOffset, maxRowGap);
  const perRow = axis(length, startOffset, endOffset, maxHangerGap);
  const hangers = rows.positions * perRow.positions;
  const hangersWithReserve = roundUpQuantity(hangers * (1 + reserve / 100));
  const anchors = hangersWithReserve * anchorsPerHanger;
  if (!Number.isSafeInteger(anchors)) throw new Error('Кількість підвісів або анкерів поза допустимим діапазоном.');

  return {
    hangerGrid: { rows, perRow, hangers },
    items: [
      { material: 'Підвіс', quantity: hangersWithReserve, unit: 'шт.' },
      { material: 'Анкер для підвісу', quantity: anchors, unit: 'шт.' },
    ],
  };
}
