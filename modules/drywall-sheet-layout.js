import { roundUpQuantity } from './material-request-draft.js';

function segments(total, stock, offset) {
  const result = [];
  for (let start = 0, end = offset || stock; start < total; end = start + stock) {
    const endAtWall = Math.min(end, total);
    result.push({ start, size: endAtWall - start });
    start = endAtWall;
  }
  return result;
}

function stockSheets(pieces, long, cross) {
  const free = [];
  let sheets = 0;
  pieces.sort((a, b) => b.cross - a.cross || b.long - a.long);
  for (const piece of pieces) {
    const index = free.findIndex(space => space.long >= piece.long && space.cross >= piece.cross);
    const freeSpace = index < 0 ? { long, cross } : free.splice(index, 1)[0];
    if (index < 0) sheets++;
    if (freeSpace.long > piece.long) free.push({ long: freeSpace.long - piece.long, cross: piece.cross });
    if (freeSpace.cross > piece.cross) free.push({ long: freeSpace.long, cross: freeSpace.cross - piece.cross });
  }
  return sheets;
}

export function drywallSheetLayout({
  direction, wallWidth, wallHeight, sheetWidth, sheetLength, layers, rowStagger,
  layerStagger = 0, crossStagger = 0, reserve = 0,
}) {
  if (!['vertical', 'horizontal'].includes(direction) || ![wallWidth, wallHeight, sheetWidth, sheetLength, layers]
    .every(value => Number.isSafeInteger(value) && value > 0) || !Number.isFinite(reserve) || reserve < 0) {
    throw new Error('Введіть розміри в цілих міліметрах, кількість шарів і запас.');
  }
  if (!Number.isSafeInteger(rowStagger) || rowStagger <= 0 || rowStagger >= sheetLength) {
    throw new Error('Зміщення сусідніх смуг має бути більшим за 0 і меншим за довжину листа.');
  }
  if (layers > 1 && (![layerStagger, crossStagger].every(Number.isSafeInteger) ||
      layerStagger <= 0 || layerStagger >= sheetLength || crossStagger <= 0 || crossStagger >= sheetWidth ||
      layerStagger === rowStagger || layerStagger === sheetLength - rowStagger)) {
    throw new Error('Задайте зміщення шарів, за яких поперечні та поздовжні стики суміжних шарів не збігаються.');
  }

  const run = direction === 'vertical' ? wallHeight : wallWidth;
  const spread = direction === 'vertical' ? wallWidth : wallHeight;
  if ((Math.ceil(run / sheetLength) + 1) * (Math.ceil(spread / sheetWidth) + 1) * layers > 5000) {
    throw new Error('Розділіть великі площини на окремі ділянки для розрахунку.');
  }

  const pieces = [];
  const pattern = Array.from({ length: layers }, (_, layer) => {
    const shift = layer % 2 ? layerStagger : 0;
    const strips = segments(spread, sheetWidth, layer % 2 ? crossStagger : 0);
    return strips.map(({ start, size }, index) => {
      const rowShift = index % 2 ? rowStagger : 0;
      const phase = (BigInt(shift) + BigInt(rowShift)) % BigInt(sheetLength);
      const parts = segments(run, sheetLength, Number(phase));
      for (const part of parts) pieces.push({ long: part.size, cross: size });
      return { start, size, joints: parts.slice(1).map(part => part.start) };
    });
  });
  const sheets = stockSheets(pieces, sheetLength, sheetWidth);
  const sheetsWithReserve = roundUpQuantity(sheets * (1 + reserve / 100));
  if (!Number.isSafeInteger(sheetsWithReserve)) throw new Error('Кількість листів поза допустимим діапазоном.');
  return { direction, layers: pattern, pieces: pieces.length, sheets, sheetsWithReserve };
}
