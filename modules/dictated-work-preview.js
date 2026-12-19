// Local, editable preview of a transcript. No persistence or submission.
const unitAliases = new Map([
  ['м²',['м²','m²','кв. м','квадратний метр','квадратні метри','квадратних метрів','квадратного метра']],
  ['м.п.',['м.п.','пог. м','погонний метр','погонні метри','погонних метрів','погонного метра']],
  ['м³',['м³','m³','куб. м','кубічний метр','кубічні метри','кубічних метрів','кубічного метра']],
  ['шт',['шт','штука','штуки','штук']],
  ['комплект',['комплект','комплекти','комплектів']],
  ['полюс',['полюс','полюси','полюсів']],
].flatMap(([unit, aliases]) => aliases.map(alias => [unitKey(alias), unit])));

const digits = new Map([
  ['нуль',0],['один',1],['одна',1],['одне',1],['два',2],['дві',2],['три',3],['чотири',4],
  ["п'ять",5],['шість',6],['сім',7],['вісім',8],["дев'ять",9],
]);
const tens = new Map([
  ['десять',10],['одинадцять',11],['дванадцять',12],['тринадцять',13],['чотирнадцять',14],
  ["п'ятнадцять",15],['шістнадцять',16],['сімнадцять',17],['вісімнадцять',18],["дев'ятнадцять",19],
  ['двадцять',20],['тридцять',30],['сорок',40],["п'ятдесят",50],['шістдесят',60],['сімдесят',70],
  ['вісімдесят',80],["дев'яносто",90],
]);
const hundreds = new Map([
  ['сто',100],['двісті',200],['триста',300],['чотириста',400],["п'ятсот",500],['шістсот',600],
  ['сімсот',700],['вісімсот',800],["дев'ятсот",900],
]);

function nameKey(value) {
  return String(value ?? '').normalize('NFC').toLocaleLowerCase('uk-UA')
    .replace(/[’ʼ]/g, "'").trim().replace(/\s+/g,' ');
}

function unitKey(value) {
  return nameKey(value).normalize('NFKC').replace(/[.\s]+/g,'');
}

function cardinal(words) {
  if (!words.length) return null;
  const firstHundred = hundreds.get(words[0]);
  const remainder = firstHundred === undefined ? words : words.slice(1);
  if (!remainder.length) return firstHundred;
  const first = digits.get(remainder[0]) ?? tens.get(remainder[0]);
  if (first === undefined) return null;
  if (remainder.length === 1 && !(firstHundred && first === 0)) return (firstHundred ?? 0) + first;
  const last = digits.get(remainder[1]);
  if (remainder.length !== 2 || first < 20 || last === undefined || last === 0) return null;
  return (firstHundred ?? 0) + first + last;
}

function quantityOf(raw) {
  const plain = raw.trim();
  let value;
  if (/^\d{1,9}(?:[.,]\d{1,2})?$/.test(plain)) {
    value = Number(plain.replace(',','.'));
  } else {
    const words = nameKey(plain).split(' ');
    const comma = words.indexOf('кома');
    const whole = words.findIndex(word => ['ціла','цілі','цілих'].includes(word));
    if (words.length === 1 && ['півтора','півтори'].includes(words[0])) {
      value = 1.5;
    } else if (words.at(-2) === 'з' && words.at(-1) === 'половиною') {
      const leading = cardinal(words.slice(0,-2));
      if (leading !== null) value = leading + 0.5;
    } else if (comma !== -1) {
      const leading = cardinal(words.slice(0,comma));
      const fraction = words.slice(comma+1).map(word => digits.get(word));
      if (leading !== null && fraction.length >= 1 && fraction.length <= 2 && fraction.every(digit => digit !== undefined)) {
        value = leading + Number(fraction.join('')) / (10 ** fraction.length);
      }
    } else if (whole !== -1) {
      const leading = cardinal(words.slice(0,whole));
      const fraction = cardinal(words.slice(whole+1,-1));
      const divisor = ['десята','десятих'].includes(words.at(-1)) ? 10
        : ['сота','сотих'].includes(words.at(-1)) ? 100 : null;
      if (leading !== null && fraction !== null && divisor && fraction < divisor) value = leading + fraction / divisor;
    } else {
      value = cardinal(words);
    }
  }
  return Number.isFinite(value) && value > 0 && value < 1000000000 ? value : null;
}

function fieldsOf(source) {
  const spoken = /^зона\s+(.+?)\s+робота\s+(.+?)\s+обсяг\s+(.+)$/iu.exec(source);
  if (spoken) return spoken.slice(1);
  const pipes = source.split('|');
  if (pipes.length === 3) return pipes;
  const explicit = source.split(/\||\s+[—–-]\s+|\s*:\s*/u);
  if (explicit.length > 1) return explicit.length === 3 ? explicit : null;
  const commas = source.split(/(?<!\d),|,(?!\d)/u);
  return commas.length === 3 ? commas : null;
}

function measurementOf(text) {
  const tokens = text.trim().split(/\s+/u);
  for (let index = 1; index < tokens.length; index++) {
    const unitText = tokens.slice(index).join(' ');
    const unit = unitAliases.get(unitKey(unitText));
    if (unit) {
      const quantityText = tokens.slice(0,index).join(' ');
      return { quantityText, unitText, quantity: quantityOf(quantityText), unit };
    }
  }
  const numericPrefix = /^(\d{1,9}(?:[.,]\d{1,2})?)\s+(.+)$/u.exec(text.trim());
  return numericPrefix
    ? { quantityText: numericPrefix[1], unitText: numericPrefix[2], quantity: quantityOf(numericPrefix[1]), unit: null }
    : { quantityText: text.trim(), unitText: '', quantity: quantityOf(text), unit: null };
}

function candidatesById(rows, label) {
  return [...new Map(rows.map(row => [row.id, { id: row.id, label: label(row) }])).values()];
}

export function prepareDictatedWork(transcript, { projectId, zones = [], catalog = [] } = {}) {
  if (typeof projectId !== 'string' || !projectId.trim() || typeof transcript !== 'string') {
    throw new TypeError('A transcript and selected project are required');
  }
  if (transcript.length > 12000) throw new RangeError('Transcript is limited to 12000 characters');
  const sources = transcript.split(/[;\r\n]+/u).map(line => line.trim()).filter(Boolean);
  if (sources.length > 50) throw new RangeError('Transcript is limited to 50 work lines');
  const scopedZones = zones.filter(row => row?.id && row.project_id === projectId);
  const scopedCatalog = catalog.filter(row => row?.id && row.project_id === projectId);
  const lines = sources.map((source, index) => {
    const fields = fieldsOf(source);
    const [zoneText, workText, measureText] = fields ? fields.map(field => field.trim()) : ['','',''];
    const measurement = measurementOf(measureText);
    const zoneName = nameKey(zoneText);
    const workName = nameKey(workText);
    const zoneCandidates = candidatesById(scopedZones.filter(zone => zoneName &&
      (zoneName === nameKey(zone.name) || zoneName === nameKey(zone.path))), zone => zone.path || zone.name);
    const zoneId = zoneCandidates.length === 1 ? zoneCandidates[0].id : null;
    const matchingWork = scopedCatalog.filter(item => zoneId && workName && nameKey(item.name) === workName &&
      (item.zone_id == null || item.zone_id === zoneId));
    const catalogCandidates = candidatesById(matchingWork.filter(item => measurement.unit &&
      (item.unit == null || unitAliases.get(unitKey(item.unit)) === measurement.unit)), item => item.name);
    const catalogId = catalogCandidates.length === 1 ? catalogCandidates[0].id : null;
    const issues = [];
    if (!fields) issues.push('structure_unknown');
    else {
      if (!zoneId) issues.push(zoneCandidates.length ? 'zone_ambiguous' : 'zone_unknown');
      if (!workName) issues.push('work_missing');
      else if (zoneId && measurement.unit && !catalogId) {
        issues.push(catalogCandidates.length ? 'catalog_ambiguous' : matchingWork.length ? 'catalog_unit_mismatch' : 'catalog_unknown');
      }
      if (measurement.quantity === null) issues.push('quantity_unrecognized');
      if (!measurement.unit) issues.push('unit_unrecognized');
    }
    return {
      source, line: index + 1, zoneText, workText, ...measurement,
      zoneId, catalogId, zoneCandidates, catalogCandidates, issues,
    };
  });
  return { projectId, requiresConfirmation: true, lines };
}
