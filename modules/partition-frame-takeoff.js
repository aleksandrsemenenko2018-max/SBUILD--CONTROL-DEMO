import { roundUpQuantity } from './material-request-draft.js';

function parseRows(text, name, width, read) {
  if (typeof text !== 'string') throw new Error(name + ': введіть рядки за наведеним форматом.');
  return text.split(/\r?\n/u).flatMap((line, index) => {
    if (!line.trim()) return [];
    const fields = line.split(';').map(cell => cell.trim());
    if (fields.length !== width) throw new Error(name + ', рядок ' + (index + 1) + ': перевірте кількість полів.');
    return [read(fields, index + 1)];
  });
}

function dimension(value, allowZero, source, line) {
  const numeric = /^\d+(?:[.,]\d+)?$/u.test(value) ? Number(value.replace(',', '.')) : NaN;
  if (!Number.isFinite(numeric) || numeric < 0 || (!allowZero && numeric === 0)) {
    throw new Error(source + ', рядок ' + line + ': перевірте розміри або кількість.');
  }
  return numeric;
}

function addCut(cuts, length, count) {
  if (count > 0) cuts.set(length, (cuts.get(length) ?? 0) + count);
}

function cutMetres(cuts, multiplier) {
  let length = 0;
  for (const [cut, count] of cuts) length += cut * roundUpQuantity(count * multiplier);
  return length / 1000;
}

export const studSpans = (length, spacing) => Math.max(1, roundUpQuantity(length / spacing));

export function partitionFrameTakeoff({ wallLength, studLength, spacing, openings, reinforcement = '', reserve = 0 }) {
  if (![wallLength, studLength, spacing].every(value => Number.isFinite(value) && value > 0) ||
      !Number.isFinite(reserve) || reserve < 0) throw new Error('Перевірте розміри перегородки, крок і запас.');

  const doors = parseRows(openings, 'Прорізи', 5, (fields, line) => {
    const [start, width, short, gap, header] = fields.map(
      (value, index) => dimension(value, index === 2 || index === 4, 'Прорізи', line));
    const end = start + width;
    const shortCount = studSpans(width, spacing) - 1;
    if (end >= wallLength || gap > width || (header > 0 && header < gap) ||
        short >= studLength || (shortCount > 0 && short === 0)) {
      throw new Error('Прорізи, рядок ' + line + ': перевірте положення, розрив, перемичку та короткі стійки.');
    }
    return { start, end, short, gap, header, shortCount, line };
  }).sort((a, b) => a.start - b.start);
  if (!doors.length) throw new Error('Додайте щонайменше один проріз.');

  const studCuts = new Map();
  let remainingTrack = 2 * wallLength;
  let previousEnd = 0;
  for (const door of doors) {
    if (door.start <= previousEnd) throw new Error('Прорізи, рядок ' + door.line + ': прорізи перетинаються або торкаються.');
    addCut(studCuts, studLength, studSpans(door.start - previousEnd, spacing) + 1);
    addCut(studCuts, door.short, door.shortCount);
    remainingTrack += door.header - door.gap;
    previousEnd = door.end;
  }
  addCut(studCuts, studLength, studSpans(wallLength - previousEnd, spacing) + 1);

  const reinforcingProfiles = new Map();
  for (const { material, length, count } of parseRows(reinforcement, 'Підсилення', 3, ([material, rawLength, rawCount], line) => {
    const length = dimension(rawLength, false, 'Підсилення', line);
    const count = dimension(rawCount, false, 'Підсилення', line);
    if (!material || !Number.isSafeInteger(count)) throw new Error('Підсилення, рядок ' + line + ': потрібні назва і ціла кількість.');
    return { material, length, count };
  })) {
    if (!reinforcingProfiles.has(material)) reinforcingProfiles.set(material, new Map());
    addCut(reinforcingProfiles.get(material), length, count);
  }

  const multiplier = 1 + reserve / 100;
  const item = (material, quantity) => ({ material, quantity, unit: 'м' });
  return [
    item('Перегородка · стійковий профіль', cutMetres(studCuts, multiplier)),
    item('Перегородка · напрямний профіль', remainingTrack * multiplier / 1000),
    ...Array.from(reinforcingProfiles, ([material, cuts]) =>
      item('Підсилення · ' + material, cutMetres(cuts, multiplier))),
  ];
}
