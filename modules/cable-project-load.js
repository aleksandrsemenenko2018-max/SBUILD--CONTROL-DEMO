export function assessCableProjectLoad({ voltage, current, maxDropPercent, candidates }) {
  if (![voltage, current, maxDropPercent].every(value => Number.isFinite(value) && value > 0) ||
      maxDropPercent >= 100) throw new Error('Перевірте напругу, струм і допустиме падіння напруги (менше за 100%).');
  if (typeof candidates !== 'string') throw new Error('Введіть параметри кабелів за проєктом.');

  const limit = voltage * (maxDropPercent / 100);
  const seen = new Set();
  const rows = [];
  for (const [index, line] of candidates.split(/\r?\n/u).entries()) {
    if (!line.trim()) continue;
    const fields = line.split(';').map(value => value.trim());
    const [section, correctedCurrent, loopResistance] = fields.map(value =>
      /^\d+(?:[.,]\d+)?$/u.test(value) ? Number(value.replace(',', '.')) : NaN);
    if (fields.length !== 3 || ![section, correctedCurrent, loopResistance].every(
      value => Number.isFinite(value) && value > 0) || seen.has(section)) {
      throw new Error('Кабелі, рядок ' + (index + 1) + ': потрібні унікальний переріз, допустимий струм і повний опір кола.');
    }
    seen.add(section);
    const dropAtDemand = current * loopResistance;
    const dropLimitedCurrent = limit / loopResistance;
    const maximumCurrent = Math.min(correctedCurrent, dropLimitedCurrent);
    const loadPowerAtLimit = maximumCurrent * (voltage - maximumCurrent * loopResistance);
    if (![dropAtDemand, maximumCurrent, loadPowerAtLimit].every(Number.isFinite) || maximumCurrent <= 0) {
      throw new Error('Розраховане навантаження поза допустимим діапазоном.');
    }
    rows.push({
      section, dropAtDemand, maximumCurrent, loadPowerAtLimit,
      meetsCurrent: current <= correctedCurrent, meetsDrop: current <= dropLimitedCurrent,
    });
  }
  if (!rows.length) throw new Error('Додайте щонайменше один перевірений варіант кабелю.');
  rows.sort((a, b) => a.section - b.section);
  const selected = rows.find(row => row.meetsCurrent && row.meetsDrop)?.section ?? null;
  return { voltageDropLimit: limit, selected, rows };
}
