export const cn69 = Object.freeze({
  name: 'Ceresit CN 69 Nivel Super',
  technicalSheet: 'https://datasheets.tdx.henkel.com/CERESIT-CN-69-uk_UA.pdf',
  dryKgPerSquareMetrePerMm: 1.8,
  bagKg: 25,
  conditionalThicknessMm: 2,
  maxThicknessMm: 40
});

// The table in the Ukrainian technical sheet specifies these only for layers
// through 10 mm under standard conditions. Keep the narrow 2 mm exception out.
const handoff = Object.freeze({
  walking: Object.freeze({ hours: 8 }),
  ceramic: Object.freeze({ hours: 48 }),
  dispersion: Object.freeze({ hours: 72, maxMoisture: 2 }),
  solvent: Object.freeze({ hours: 168, maxMoisture: 0.5 }),
});

export function checkCn69Handoff({ conditions, thickness, hours, next, moisture, ceramicRoom }) {
  if (conditions !== true)
    return 'Без підтверджених нормальних умов не робіть висновок за часом. Звірте умови та готовність за листом виробника.';
  if (!Number.isFinite(thickness) || thickness <= cn69.conditionalThicknessMm || thickness > 10)
    return 'Ця перевірка лише для шару понад 2 і до 10 мм. Для інших товщин не екстраполюйте цей строк.';
  if (!Object.hasOwn(handoff, next))
    return 'Оберіть технологічне пересування або конкретний вид фінішного покриття та клею.';
  const rule = handoff[next];
  if (!Number.isInteger(hours) || hours < 0)
    return 'Вкажіть повні години після фактичного укладання суміші.';
  if (hours < rule.hours)
    return 'Ще не минуло ' + rule.hours + ' годин. Не починайте обраний етап за цією перевіркою.';
  if (rule.maxMoisture !== undefined &&
      (!Number.isFinite(moisture) || moisture < 0 || moisture > rule.maxMoisture))
    return 'За виміром не підтверджено допустиму вологість, до ' + rule.maxMoisture.toLocaleString('uk-UA') + '% CM. Не укладайте це покриття.';
  // The Ukrainian CN 69 sheet requires additional waterproofing in high-moisture rooms.
  if (next === 'ceramic') {
    if (ceramicRoom === 'wet-unconfirmed')
      return 'Для ванної, душової чи іншого вологого приміщення потрібна підтверджена додаткова гідроізоляція. Не починайте облицювання.';
    if (ceramicRoom !== 'normal' && ceramicRoom !== 'wet-confirmed')
      return 'Перш ніж перейти до плитки, уточніть, чи це приміщення з високим зволоженням.';
  }
  if (next === 'walking')
    return 'Строк для пересування минув. Це не є дозволом на покриття.';
  return 'Строк для обраного покриття минув. Потрібні огляд і перевірка умов укладання за проєктом та технічними листами.';
}
