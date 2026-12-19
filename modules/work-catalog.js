import { templates } from './quality-templates.js';

// Local display identifiers are independent of persisted report and estimate catalog IDs.
export const workCatalogVersion = 'sbuild-work-catalog-v1';

const specialtyLabels = [
  ['plaster','Штукатурні роботи'],['drywall','Гіпсокартон'],['plumbing','Сантехніка'],
  ['electrical','Електрика'],['roofing','Покрівля'],['painting','Малярні роботи'],
  ['tiling','Облицювання плиткою'],['concrete','Бетонні роботи'],['masonry','Мурування'],
  ['flooring','Улаштування підлог'],['facade','Фасадні роботи'],['waterproofing','Гідроізоляція'],
  ['general','Загальнобудівельні'],
];

const specialties = Object.freeze(specialtyLabels.map(([id,label]) => Object.freeze({ id,label })));
const specialtyById = new Map(specialties.map(row => [row.id,row]));
const fallbackInspections = {
  waterproofing: ['Основа підготовлена','Кути й стики армовані','Контроль товщини та кількості шарів',
    'Гідроізоляція сфотографована до закриття'],
  general: ['Матеріали відповідають проєкту','Розміри й геометрія перевірені',
    'Приховані роботи зафіксовані','Робоче місце прибране'],
};

function inspectionSteps(specialtyId) {
  const labels = templates[specialtyId] || fallbackInspections[specialtyId] || [];
  return Object.freeze(labels.map((label,index) => Object.freeze({ order:index+1,label })));
}

const breakerModes = Object.freeze([
  Object.freeze({ id:'devices',label:'За штуками',unit:'шт' }),
  Object.freeze({ id:'poles',label:'За полюсами',unit:'полюс' }),
]);

const operations = {
  plaster: [['substrate','Підготовка основи під штукатурку','м²'],['coat','Нанесення штукатурного шару','м²']],
  drywall: [['frame','Монтаж каркаса ГКЛ','м.п.'],['cladding','Обшивка каркаса листами ГКЛ','м²']],
  plumbing: [['pipes','Монтаж ділянки трубопроводу','м.п.'],['fixtures','Монтаж сантехнічних приладів','шт']],
  roofing: [['membrane','Укладання покрівельної мембрани','м²'],['cover','Монтаж покрівельного покриття','м²']],
  painting: [['primer','Ґрунтування поверхні під фарбування','м²'],['coat','Фарбування поверхні','м²']],
  tiling: [['layout','Облицювання поверхні плиткою','м²'],['joints','Заповнення плиткових швів','м²']],
  concrete: [['forms','Монтаж опалубки','м²'],['placement','Укладання бетонної суміші','м³']],
  masonry: [['walls','Мурування стін','м³'],['partitions','Мурування перегородок','м²']],
  flooring: [['screed','Улаштування стяжки','м²'],['finish','Монтаж підлогового покриття','м²']],
  facade: [['insulation','Монтаж фасадного утеплювача','м²'],['reinforced-layer','Улаштування армованого фасадного шару','м²']],
  waterproofing: [['coat','Нанесення гідроізоляційного шару','м²'],['junctions','Гідроізоляція стиків та примикань','м.п.']],
  general: [['dismantling','Демонтаж визначеної конструкції','м²'],['preparation','Підготовка зони виконання робіт','м²']],
};
const work = specialties.map(({ id,label }) => ({
  id:id + '.work',specialtyId:id,label,inspectionSteps:inspectionSteps(id),
  operationIds:Object.freeze(id === 'electrical'
    ? ['electrical.panel-installation'] : operations[id].map(([slug]) => id + '.' + slug)),
}));
for (const [specialtyId, positions] of Object.entries(operations)) {
  for (const [slug,label,unit] of positions) {
    work.push({id:specialtyId + '.' + slug,specialtyId,label,unit,
      operationIds:Object.freeze([]),inspectionSteps:Object.freeze([]),requirement:54});
  }
}
work.push({
  id:'electrical.panel-installation',specialtyId:'electrical',label:'Монтаж електрощитів',
  inspectionSteps:inspectionSteps('electrical'),
  operationIds:Object.freeze(['electrical.panel-enclosure','electrical.breaker-count','electrical.panel-labeling','electrical.panel-handover']),
  requirement:56,
},{
  id:'electrical.breaker-count',specialtyId:'electrical',label:'Облік автоматів за штуками або полюсами',
  operationIds:Object.freeze([]),inspectionSteps:Object.freeze([]),quantityModes:breakerModes,
  requirement:57,
});
for (const [id,label,unit] of [
  ['electrical.panel-enclosure','Встановлення корпусу щита','шт'],
  ['electrical.panel-labeling','Маркування груп щита','шт'],
  ['electrical.panel-handover','Комплект документів і перевірок щита','комплект'],
]) {
  work.push({id,specialtyId:'electrical',label,unit,
    operationIds:Object.freeze([]),inspectionSteps:Object.freeze([]),requirement:56});
}
const entries = Object.freeze(work.map(row => Object.freeze(row)));
const byId = new Map(entries.map(row => [row.id,row]));

function searchKey(value) {
  return value.normalize('NFC').toLocaleLowerCase('uk-UA')
    .replace(/[’ʼ]/g,"'").replace(/[^\p{L}\p{N}']+/gu,' ').trim();
}

export function listWorkSpecialties() {
  return specialties;
}

export function getCatalogWork(id) {
  return byId.get(id) ?? null;
}

export function searchWorkCatalog({ specialtyId = null, query = '', limit = 50 } = {}) {
  if (typeof query !== 'string' || query.length > 120 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new RangeError('Use a search up to 120 characters and a limit between 1 and 100');
  }
  if (specialtyId !== null && !specialtyById.has(specialtyId)) return [];
  const key = searchKey(query);
  if (query.trim() && !key) return [];
  const terms = key ? key.split(/\s+/u) : [];
  return entries.filter(row => {
    if (specialtyId !== null && row.specialtyId !== specialtyId) return false;
    const readable = searchKey(row.label + ' ' + specialtyById.get(row.specialtyId).label);
    return terms.every(term => readable.includes(term));
  }).slice(0,limit);
}

// A pole total is a count of installed devices weighted by the entered pole
// count. It never infers that count from a design, a model name or a price.
export function measurePanelBreakers({ mode, deviceGroups } = {}) {
  const measurement = breakerModes.find(option => option.id === mode);
  if (!measurement || !Array.isArray(deviceGroups) || !deviceGroups.length || deviceGroups.length > 50) {
    throw new RangeError('Choose a breaker quantity mode and between 1 and 50 device groups');
  }
  const allowedCount = value => Number.isSafeInteger(value) && value > 0 && value < 1000000000;
  let deviceCount = 0;
  let quantity = 0;
  for (const group of deviceGroups) {
    const count = group?.deviceCount;
    if (!allowedCount(count) || (mode === 'poles' && !allowedCount(group.polesPerDevice))) {
      throw new RangeError('Enter a positive integer device count and explicit poles for each group when counting poles');
    }
    deviceCount += count;
    quantity += mode === 'devices' ? count : count * group.polesPerDevice;
    if (!allowedCount(deviceCount) || !allowedCount(quantity)) {
      throw new RangeError('Breaker quantities exceed the supported count');
    }
  }
  return { mode,deviceCount,quantity,unit:measurement.unit };
}

export function listMeasureOperationChoices(unit) {
  return entries.flatMap(row => row.quantityModes
    ? row.quantityModes.filter(mode => mode.unit === unit).map(mode => ({
        key: row.id + '.' + mode.id, label: row.label + ' · ' + mode.label
      }))
    : row.unit === unit ? [{ key: row.id, label: row.label }] : []);
}
