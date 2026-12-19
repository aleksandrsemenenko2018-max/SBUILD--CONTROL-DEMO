import { assessCableProjectLoad } from './cable-project-load.js';
import { hangerAnchorLayout } from './hanger-anchor-layout.js';
import { drywallSheetLayout } from './drywall-sheet-layout.js';
import { plasterConsumption } from './estimate-finance.js';
import { cn69 } from './cn69-specification.js';
import { partitionFrameTakeoff, studSpans } from './partition-frame-takeoff.js';
import { membraneCutPlan } from './membrane-cut-plan.js';
import { procurementQuantity, roundUpQuantity } from './material-request-draft.js';

const area = { name: 'area', label: 'Площа, м²' };
const thickness = { name: 'thickness', label: 'Товщина шару, мм' };
const consumption = { name: 'rate', label: 'Витрата за даними виробника, кг/м² на 1 мм' };
const bagWeight = { name: 'packageSize', label: 'Маса мішка, кг' };
const netSurface = { name: 'area', label: 'Чиста площа покриття, м²' };
const layers = { name: 'coats', label: 'Кількість шарів', whole: true };
const volumePackage = { name: 'packageSize', label: 'Об’єм одного паковання, л' };
const routeLength = { name: 'length', label: 'Довжина траси, м' };
const wallLengthMm = { name: 'wallLength', label: 'Довжина перегородки, мм' };
const studLengthMm = { name: 'studLength', label: 'Довжина повної стійки за проєктом, мм' };
const studSpacingMm = { name: 'spacing', label: 'Найбільший крок між осями стійок за проєктом, мм' };

function cornerStock({ edges, stockLength, sawKerf, reuseOffcuts, multiplier }) {
  if (![0, 1].includes(reuseOffcuts) || sawKerf >= stockLength) {
    throw new Error('Перевірте режим використання залишків і ширину пропилу.');
  }
  if (typeof edges !== 'string') throw new Error('Введіть довжини й кількість ребер окремими рядками.');
  const byLength = new Map();
  for (const [index, line] of edges.split(/\r?\n/u).entries()) {
    if (!line.trim()) continue;
    const values = line.split(';').map(value => value.trim());
    const [length, count] = values.map(Number);
    if (values.length !== 2 || values.some(value => !/^\d+$/u.test(value)) ||
        !Number.isSafeInteger(count) || count <= 0 || length <= 0 || length > stockLength ||
        (length < stockLength && length + sawKerf > stockLength)) {
      throw new Error('Ребра, рядок ' + (index + 1) + ': перевірте довжину, пропил та цілу кількість. Стики не враховуються.');
    }
    byLength.set(length, (byLength.get(length) ?? 0) + count);
  }
  if (!byLength.size) throw new Error('Додайте щонайменше одне ребро.');
  const cuts = [...byLength].map(([length, count]) => [length, roundUpQuantity(count * multiplier)]);
  const total = cuts.reduce((sum, [, count]) => sum + count, 0);
  if (!Number.isSafeInteger(total)) throw new Error('Кількість ребер поза допустимим діапазоном.');
  if (!reuseOffcuts) return total;
  if (total > 5000) throw new Error('Для розкрою із залишками розділіть обсяг на групи до 5000 ребер із запасом.');

  // First-fit decreasing produces a feasible takeoff, without assuming an optimal cutting pattern.
  const remaining = [];
  for (const [length, count] of cuts.sort(([left], [right]) => right - left)) {
    for (let index = 0; index < count; index++) {
      const stock = remaining.findIndex(left => left === length || left >= length + sawKerf);
      if (stock < 0) remaining.push(length === stockLength ? 0 : stockLength - length - sawKerf);
      else remaining[stock] = remaining[stock] === length ? 0 : remaining[stock] - length - sawKerf;
    }
  }
  return remaining.length;
}

const corners = {
  guidance: 'Кожне ребро вирізається з однієї цілої планки. Дозволяйте використання залишків лише для того самого профілю за погодженою схемою. Запас округлюється до цілих деталей кожної довжини. Розкрій дає придатну оцінку закупівлі.',
  fields: [
    { name: 'edges', label: 'Ребра: довжина в мм; кількість (один запис на рядок)', multiline: true, placeholder: '1850; 2\n850; 4' },
    { name: 'stockLength', label: 'Довжина планки, мм', whole: true },
    { name: 'packageSize', label: 'Планок в одному пакованні (1 для поштучної закупівлі)', whole: true },
    { name: 'sawKerf', label: 'Втрати від одного пропилу, мм (0 за відсутності)', whole: true, nonnegative: true },
    { name: 'reuseOffcuts', label: 'Залишки: 0 — не використовувати, 1 — дозволені для цього профілю',
      whole: true, nonnegative: true }
  ],
  unit: 'шт.',
  packageUnit: 'пак.',
  whole: true,
  measure: cornerStock
};

const coating = {
  fields: [area, thickness, consumption, bagWeight],
  unit: 'кг',
  packageUnit: 'міш.',
  coverage: ({ thickness, rate, packageSize }) => packageSize / (thickness * rate),
  measure: ({ area, thickness, rate, packageSize, reserve }) =>
    plasterConsumption(area, thickness, rate, packageSize, reserve).kg
};

function drywallCalculator(direction, label) {
  return {
    label,
    requestMaterial: 'Лист гіпсокартону',
    guidance: 'Прямокутна площина без прорізів. Вкажіть розміри в мм та зміщення стиків за проєктом. Для одного шару введіть нулі в полях зміщення шарів. Листи рахуються за геометрично придатним розкроєм із залишків однакових листів без повороту деталей.',
    fields: [
      { name: 'wallWidth', label: 'Ширина стіни, мм', whole: true },
      { name: 'wallHeight', label: 'Висота стіни, мм', whole: true },
      { name: 'sheetWidth', label: 'Ширина листа, мм', whole: true },
      { name: 'sheetLength', label: 'Довжина листа, мм', whole: true },
      { name: 'layers', label: 'Кількість шарів на одній стороні', whole: true },
      { name: 'rowStagger', label: 'Зміщення стиків уздовж листа між сусідніми смугами, мм', whole: true },
      { name: 'layerStagger', label: 'Зміщення уздовж листа між шарами, мм', whole: true, nonnegative: true },
      { name: 'crossStagger', label: 'Зміщення поперек листа між шарами, мм', whole: true, nonnegative: true }
    ],
    unit: 'шт.',
    whole: true,
    measure: input => {
      const layout = drywallSheetLayout({ ...input, direction });
      return { measured: layout.sheetsWithReserve, layout };
    }
  };
}

export const materialCalculators = {
  plaster: { ...coating, label: 'Штукатурка' },
  putty: { ...coating, label: 'Шпаклівка' },
  starterPutty: {
    ...coating,
    label: 'Стартова шпаклівка',
    guidance: 'Введіть товщину вирівнювального шару, витрату на 1 мм і фасування з технічного листа вашої стартової суміші. Якщо витрата наведена для іншої товщини, спершу переведіть її в кг/м² на 1 мм лише для дозволеного виробником діапазону.'
  },
  finishingPutty: {
    ...coating,
    label: 'Фінішна шпаклівка',
    guidance: 'Введіть товщину фінішного шару та норму на 1 мм для вашого продукту. Для готових паст, де виробник указує витрату на рекомендований шар, звірте одиниці й товщину перед перерахунком.',
    source: 'https://knauf.com/uk-UA/p/produkt/shpaklivka-rotband-finish-20928_0150'
  },
  profiles: {
    label: 'Профілі (орієнтовно, без карти розкрою)',
    fields: [
      area,
      { name: 'rate', label: 'Довжина профілю за схемою монтажу, м/м²' },
      { name: 'packageSize', label: 'Довжина одного профілю, м' }
    ],
    unit: 'м',
    packageUnit: 'шт. (мінімум за сумарною довжиною)',
    measure: ({ area, rate, multiplier }) => area * rate * multiplier
  },
  wallStudProfiles: {
    label: 'Стійковий профіль прямої стіни',
    guidance: 'Для суцільної прямої стіни без прорізів. Введіть найбільший крок між осями стійок і довжину однієї стійки за проєктом. Розрахунок включає по стійці на кожному краю, а запас округлюється до цілої стійки. Напрямні та підсилення рахуються окремо.',
    fields: [
      { name: 'wallLength', label: 'Довжина стіни, мм' },
      { name: 'studLength', label: 'Довжина стійки за висотою стіни, мм' },
      { name: 'spacing', label: 'Найбільший крок між осями стійок за проєктом, мм' }
    ],
    unit: 'м',
    measure: ({ wallLength, studLength, spacing, multiplier }) => {
      const spans = studSpans(wallLength, spacing);
      const studs = roundUpQuantity((spans + 1) * multiplier);
      return studs * studLength / 1000;
    }
  },
  partitionStudProfiles: {
    label: 'Перегородка з дверима · стійкові профілі',
    guidance: 'Для одного внутрішнього дверного прорізу. Введіть відстані по осях стійок і довжини за кресленням. Враховано стійки на кінцях перегородки, по одній стійці біля кожного боку прорізу та короткі стійки над ним. Додаткові підсилення визначає проєкт.',
    fields: [
      wallLengthMm, studLengthMm, studSpacingMm,
      { name: 'leftSpan', label: 'Відстань від лівої крайньої стійки до осі стійки прорізу, мм' },
      { name: 'doorSpan', label: 'Відстань між осями стійок прорізу, мм' },
      { name: 'shortStudLength', label: 'Довжина короткої стійки над перемичкою за проєктом, мм' }
    ],
    unit: 'м',
    measure: ({ wallLength, studLength, spacing, leftSpan, doorSpan, shortStudLength, multiplier }) => {
      const rightSpan = wallLength - leftSpan - doorSpan;
      if (rightSpan <= 0) throw new Error('Проріз має бути між крайніми стійками перегородки.');
      if (shortStudLength >= studLength) throw new Error('Стійка над перемичкою має бути коротшою за повну стійку.');
      const fullStuds = studSpans(leftSpan, spacing) + studSpans(rightSpan, spacing) + 2;
      const shortStuds = studSpans(doorSpan, spacing) - 1;
      return (roundUpQuantity(fullStuds * multiplier) * studLength +
        roundUpQuantity(shortStuds * multiplier) * shortStudLength) / 1000;
    }
  },
  partitionTrackProfiles: {
    label: 'Перегородка з дверима · напрямні профілі',
    guidance: 'Верхня напрямна проходить по всій довжині, нижня переривається в прорізі. Введіть довжину заготовки перемички з креслення, якщо перемичка з того самого профілю. За іншого матеріалу введіть 0 для перемички та розрахуйте її окремо.',
    fields: [
      wallLengthMm,
      { name: 'floorGap', label: 'Розрив нижньої напрямної в дверному прорізі, мм' },
      { name: 'headerLength', label: 'Довжина заготовки перемички, мм (0 для іншого профілю)', nonnegative: true }
    ],
    unit: 'м',
    measure: ({ wallLength, floorGap, headerLength, multiplier }) => {
      if (floorGap >= wallLength) throw new Error('Розрив напрямної має бути коротшим за перегородку.');
      if (headerLength > 0 && headerLength < floorGap) throw new Error('Заготовка перемички має перекривати проріз.');
      return (2 * wallLength - floorGap + headerLength) * multiplier / 1000;
    }
  },
  multiOpeningPartition: {
    label: 'Перегородка · кілька прорізів та підсилення',
    guidance: 'Для прямої перегородки з дверними прорізами. У рядку прорізу вкажіть відстань від лівої крайньої стійки до осі лівої стійки прорізу; відстань між осями стійок прорізу; довжину короткої стійки (0, якщо вона не потрібна); розрив нижньої напрямної; довжину перемички з напрямного профілю (0 для іншого матеріалу). Усі розміри в мм. Підсилення: назва профілю; довжина заготовки у мм; кількість. Один запис на рядок.',
    fields: [
      wallLengthMm, studLengthMm, studSpacingMm,
      { name: 'openings', label: 'Прорізи: 5 значень через крапку з комою', multiline: true, placeholder: '1200; 900; 500; 850; 1100' },
      { name: 'reinforcement', label: 'Підсилення: 3 значення через крапку з комою', multiline: true,
        optional: true, placeholder: 'UA 75; 2600; 2' }
    ],
    takeoff: partitionFrameTakeoff
  },
  aluminumCorners: { ...corners, label: 'Алюмінієвий кутик' },
  perforatedCorners: { ...corners, label: 'Перфорований кутик' },
  facadeCorners: { ...corners, label: 'Фасадний кутик' },
  drywallVertical: drywallCalculator('vertical', 'Гіпсокартон · вертикально'),
  drywallHorizontal: drywallCalculator('horizontal', 'Гіпсокартон · горизонтально'),
  windowProfiles: {
    label: 'Профіль віконного примикання',
    guidance: 'Виміряйте довжини по лініях монтажу профілю. Для однакових прорізів введіть розміри одного. Виберіть один горизонтальний бік, якщо підвіконний вузол виконано окремо, або два, якщо профіль проходить і по низу. Результат — сумарна довжина для закупівлі за метражем.',
    fields: [
      { name: 'width', label: 'Горизонтальна довжина по лінії монтажу, м' },
      { name: 'height', label: 'Вертикальна довжина по лінії монтажу, м' },
      { name: 'horizontalSides', label: 'Кількість горизонтальних боків з профілем (1 або 2)', whole: true },
      { name: 'windows', label: 'Кількість однакових прорізів', whole: true }
    ],
    unit: 'м',
    measure: ({ width, height, horizontalSides, windows, multiplier }) => {
      if (horizontalSides > 2) throw new Error('Вкажіть один або два горизонтальні боки з профілем.');
      return (2 * height + horizontalSides * width) * windows * multiplier;
    }
  },
  hangerAnchors: {
    label: 'Підвіси й анкери · сітка за проєктом',
    guidance: 'Для прямокутної ділянки. Введіть крайові відступи, найбільший крок і кількість анкерів на підвіс за проєктом. Точки на кожній осі розміщуються рівномірно між заданими крайніми точками. Запас анкерів відповідає кількості підвісів із запасом.',
    fields: [
      { name: 'width', label: 'Ширина ділянки поперек рядів, мм', whole: true },
      { name: 'length', label: 'Довжина ділянки вздовж рядів, мм', whole: true },
      { name: 'leftOffset', label: 'Відступ першого ряду від лівого краю, мм', whole: true, nonnegative: true },
      { name: 'rightOffset', label: 'Відступ останнього ряду від правого краю, мм', whole: true, nonnegative: true },
      { name: 'startOffset', label: 'Відступ першого підвісу від початку ряду, мм', whole: true, nonnegative: true },
      { name: 'endOffset', label: 'Відступ останнього підвісу від кінця ряду, мм', whole: true, nonnegative: true },
      { name: 'maxRowGap', label: 'Найбільший крок між рядами за проєктом, мм', whole: true },
      { name: 'maxHangerGap', label: 'Найбільший крок підвісів уздовж ряду за проєктом, мм', whole: true },
      { name: 'anchorsPerHanger', label: 'Анкерів на один підвіс за проєктом', whole: true }
    ],
    takeoff: hangerAnchorLayout
  },
  fasteners: {
    label: 'Кріплення',
    fields: [
      area,
      { name: 'rate', label: 'Кількість кріплень за схемою монтажу, шт./м²' },
      { name: 'packageSize', label: 'Кількість у пакованні, шт.', whole: true }
    ],
    unit: 'шт.',
    packageUnit: 'пак.',
    whole: true,
    measure: ({ area, rate, multiplier }) => area * rate * multiplier
  },
  paintVolume: {
    label: 'Фарба · об’єм',
    requestMaterial: 'Фарба',
    guidance: 'Приклад виробника для CapaSilan: приблизно 140 мл/м² на один шар по гладкій поверхні. Введіть норму для вашої основи й фарби.',
    source: 'https://www.caparol.ua/produkti/farbi/interjerni-farbi/interjerni-farbi-ekstra-klasu/capasilan',
    fields: [
      netSurface, layers, { name: 'rate', label: 'Витрата фарби на один шар, мл/м²' }, volumePackage
    ],
    unit: 'л',
    packageUnit: 'пак.',
    measure: ({ area, coats, rate, multiplier }) => area * coats * (rate / 1000) * multiplier
  },
  paintMass: {
    label: 'Фарба · маса',
    requestMaterial: 'Фарба',
    guidance: 'Приклад виробника для Śnieżka EKO: 7–9 м²/кг за один шар залежно від основи. Введіть покривну здатність для вашого матеріалу.',
    source: 'https://www.sniezka.ua/produkt/sniezka-eko',
    fields: [
      netSurface, layers, { name: 'rate', label: 'Площа покриття одним кілограмом за один шар, м²/кг' },
      { name: 'packageSize', label: 'Маса одного паковання, кг' }
    ],
    unit: 'кг',
    packageUnit: 'пак.',
    measure: ({ area, coats, rate, multiplier }) => (area * coats / rate) * multiplier
  },
  primer: {
    label: 'Ґрунтівка готова до застосування',
    requestMaterial: 'Ґрунтівка',
    guidance: 'Для готової Ceresit CT 17 технічний лист наводить 0,1–0,2 л/м² і визначає кількість шарів за станом основи. Введіть перевірену сумарну витрату для вашої поверхні.',
    source: 'https://datasheets.tdx.henkel.com/CERESIT-CT-17-uk_UA.pdf',
    fields: [
      netSurface, { name: 'rate', label: 'Сумарна витрата готової ґрунтівки, л/м²' }, volumePackage
    ],
    unit: 'л',
    packageUnit: 'пак.',
    measure: ({ area, rate, multiplier }) => area * rate * multiplier
  },
  waterproofing: {
    label: 'Обмазувальна гідроізоляція',
    guidance: 'Введіть сумарну витрату матеріалу на всі шари за технічним листом для вашої основи. Приклад технічного листа — Ceresit CL 51. Стрічки та манжети рахуються окремо.',
    source: 'https://datasheets.tdx.henkel.com/CERESIT-CL-51-uk_UA.pdf',
    fields: [
      netSurface, { name: 'rate', label: 'Сумарна витрата на всі шари, кг/м²' },
      { name: 'packageSize', label: 'Маса одного паковання, кг' }
    ],
    unit: 'кг',
    packageUnit: 'пак.',
    measure: ({ area, rate, multiplier }) => area * rate * multiplier
  },
  tile: {
    label: 'Облицювальна плитка',
    guidance: 'Орієнтир за чистою площею. Запас введіть за схемою укладання та картою підрізок.',
    fields: [
      { name: 'area', label: 'Чиста площа облицювання, м²' },
      { name: 'tileLength', label: 'Фактична довжина плитки, мм' },
      { name: 'tileWidth', label: 'Фактична ширина плитки, мм' },
      { name: 'packageSize', label: 'Плиток у коробці, шт.', whole: true }
    ],
    unit: 'шт.',
    packageUnit: 'кор.',
    whole: true,
    measure: ({ area, tileLength, tileWidth, multiplier }) =>
      area / ((tileLength / 1000) * (tileWidth / 1000)) * multiplier
  },
  grout: {
    label: 'Затирка для плитки',
    guidance: 'Візьміть норму витрати з технічного листа для вашого формату плитки й розмірів шва.',
    fields: [
      { name: 'area', label: 'Площа облицювання, м²' },
      { name: 'rate', label: 'Витрата сухої суміші за технічним листом, кг/м²' },
      { name: 'packageSize', label: 'Маса паковання, кг' }
    ],
    unit: 'кг',
    packageUnit: 'пак.',
    measure: ({ area, rate, multiplier }) => area * rate * multiplier
  },
  roofMembrane: {
    label: 'Покрівельна мембрана',
    guidance: 'Одна прямокутна ділянка, цілі паралельні смуги. Припуски додайте до відповідних розмірів. Боковий нахлест звірте з технічним листом і схемою монтажу. Запас додається цілими смугами.',
    source: 'https://www2.proclima.com/products/external-sealing/solitex-mento-plus/application-guide/photo-gallery-installation-108',
    fields: [
      { name: 'spanWidth', label: 'Розмір ділянки поперек смуг, мм', whole: true },
      { name: 'stripLength', label: 'Довжина смуги з припусками, мм', whole: true },
      { name: 'rollWidth', label: 'Ширина рулону, мм', whole: true },
      { name: 'rollLength', label: 'Довжина рулону, мм', whole: true },
      { name: 'sideOverlap', label: 'Боковий нахлест за проєктом, мм', whole: true }
    ],
    unit: 'рул.',
    whole: true,
    measure: inputs => {
      const plan = membraneCutPlan(inputs);
      return { measured: plan.rolls, cutPlan: plan };
    }
  },
  cn69Screed: {
    label: cn69.name,
    guidance: 'Розрахунок сухої суміші за рівномірним шаром. Орієнтир виробника — 1,8 кг/м² на 1 мм, мішок 25 кг. Шар 2 мм передбачений лише для окремих умов із технічного листа.',
    source: cn69.technicalSheet,
    fields: [netSurface, { name: 'thickness', label: 'Товщина шару, понад 2 і до 40 мм включно' }],
    unit: 'кг',
    packageUnit: 'міш.',
    packageSize: cn69.bagKg,
    measure: ({ area, thickness, reserve }) => {
      if (thickness <= cn69.conditionalThicknessMm || thickness > cn69.maxThicknessMm) {
        throw new Error('Для розрахунку CN 69 виберіть шар понад 2 мм і до 40 мм включно. Звірте проєкт із технічним листом.');
      }
      return plasterConsumption(area, thickness, cn69.dryKgPerSquareMetrePerMm, cn69.bagKg, reserve).kg;
    }
  },
  concrete: {
    label: 'Бетонна суміш',
    guidance: 'Для ділянки з рівномірною товщиною за проєктом. Результат показує обʼєм готової суміші.',
    fields: [
      { name: 'area', label: 'Площа бетонування, м²' },
      { name: 'thickness', label: 'Проєктна товщина, мм' }
    ],
    unit: 'м³',
    measure: ({ area, thickness, multiplier }) => area * (thickness / 1000) * multiplier
  },
  cableProjectLoad: {
    label: 'Кабель · переріз і навантаження за даними проєкту',
    guidance: 'Однофазне коло з активним навантаженням. Введіть допустимий струм після проєктних поправок і повний активний опір робочого кола в Омах за робочої температури (провід до навантаження та зворотний провід). Розрахунок перевіряє введені межі струму й падіння напруги.',
    fields: [
      { name: 'voltage', label: 'Напруга на початку кола, В' },
      { name: 'current', label: 'Потрібний струм, А' },
      { name: 'maxDropPercent', label: 'Граничне падіння напруги за проєктом, %' },
      { name: 'candidates', label: 'Варіанти: переріз, мм²; допустимий струм, А; повний опір, Ом',
        multiline: true, placeholder: '2,5; 20; 0,76' }
    ],
    assessment: assessCableProjectLoad
  },
  cable: {
    label: 'Кабель',
    fields: [routeLength, { name: 'runs', label: 'Кількість кабелів на трасі', whole: true }],
    unit: 'м',
    measure: ({ length, runs, multiplier }) => length * runs * multiplier
  }
};

export function calculateMaterial(kind, values) {
  if (!Object.hasOwn(materialCalculators, kind)) {
    throw new Error('Виберіть матеріал.');
  }

  const calculator = materialCalculators[kind];
  const inputs = {};
  for (const field of calculator.fields) {
    const value = values[field.name];
    if (field.multiline) {
      inputs[field.name] = value ?? '';
      continue;
    }
    const numeric = typeof value === 'string' && value.trim() ? Number(value) : value;
    if (!Number.isFinite(numeric) || (field.nonnegative ? numeric < 0 : numeric <= 0) || (field.whole && !Number.isSafeInteger(numeric))) {
      throw new Error('Перевірте значення поля «' + field.label + '».');
    }
    inputs[field.name] = numeric;
  }

  const reserveValue = values.reserve ?? 0;
  const reserve = typeof reserveValue === 'string' && reserveValue.trim() ? Number(reserveValue) : reserveValue;
  if (!Number.isFinite(reserve) || reserve < 0) {
    throw new Error('Вкажіть невід’ємний відсоток запасу.');
  }
  inputs.reserve = reserve;
  inputs.multiplier = 1 + reserve / 100;

  if (calculator.assessment) return { cableAssessment: calculator.assessment(inputs) };
  if (calculator.takeoff) {
    const takeoff = calculator.takeoff(inputs);
    const result = Array.isArray(takeoff) ? { items: takeoff } : takeoff;
    if (result.items.some(item => !Number.isFinite(item.quantity) || item.quantity <= 0)) {
      throw new Error('Перевірте діапазон введених значень.');
    }
    return result;
  }
  const result = calculator.measure(inputs);
  const { measured, cutPlan, layout } = typeof result === 'number' ? { measured: result } : result;
  const quantity = calculator.whole ? roundUpQuantity(measured) : measured;
  const packageSize = calculator.packageSize ?? inputs.packageSize;
  const packageCount = calculator.packageUnit ? roundUpQuantity(quantity / packageSize) : null;
  const coveragePerBag = calculator.coverage?.(inputs);
  if ((coveragePerBag !== undefined && (!Number.isFinite(coveragePerBag) || coveragePerBag <= 0)) ||
      !Number.isFinite(quantity) || quantity <= 0 || (calculator.whole && !Number.isSafeInteger(quantity)) ||
      (packageCount !== null && (!Number.isSafeInteger(packageCount) || packageCount <= 0))) {
    throw new Error('Перевірте діапазон введених значень.');
  }

  return { quantity, unit: calculator.unit, packageCount, packageUnit: calculator.packageUnit ?? null,
    ...(coveragePerBag !== undefined ? { coveragePerBag } : {}),
    ...(cutPlan ? { cutPlan } : {}),
    ...(layout ? { layout } : {}) };
}

export function materialRequestOptions(kind, calculation) {
  const calculator = Object.hasOwn(materialCalculators, kind) ? materialCalculators[kind] : null;
  if (calculator?.takeoff && Array.isArray(calculation.items)) {
    return calculation.items.map((item, index) => {
      const measured = procurementQuantity(item.quantity);
      if (measured === null) throw new Error('Кількість поза діапазоном заявки.');
      return { ...item, id: 'profile-' + index, quantity: measured };
    });
  }
  if (!calculator || calculation.unit !== calculator.unit || !Number.isFinite(calculation.quantity) ||
      calculation.quantity <= 0) throw new Error('Спочатку виконайте розрахунок матеріалу.');

  const measured = procurementQuantity(calculation.quantity);
  const material = calculator.requestMaterial ?? calculator.label;
  const options = [];
  if (measured !== null) {
    options.push({
      id: 'measured', material, unit: calculator.unit, quantity: measured
    });
  }
  if (calculator.packageUnit && Number.isSafeInteger(calculation.packageCount) && calculation.packageCount > 0) {
    options.push({
      id: 'packaged', material, unit: calculator.packageUnit, quantity: calculation.packageCount
    });
  }
  if (!options.length) throw new Error('Кількість поза діапазоном заявки.');
  return options;
}
