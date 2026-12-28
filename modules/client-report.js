import {approvedRate,requireFinalReport} from './financial-readiness.js';
import { getAppLanguage, translateAppText } from './app-language.js';
import { appendClientPurchasePlanRows, renderClientPurchasePlan } from "./client-purchase-plan.js";
import { chargeLines, clientChargeLabels } from './client-report-charges.js';
import { clientFinancialBalanceLabelKey } from './client-report-financial-balance.js';
import { spreadsheetSum } from './spreadsheet.js';

const amount = new Intl.NumberFormat('uk-UA', {
  style: 'currency',
  currency: 'UAH'
});

function dateOnly(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date;
}

export function reportWeek(start) {
  const date = dateOnly(start);
  if (!date) throw new Error('Вкажіть коректну дату початку тижня.');
  date.setUTCDate(date.getUTCDate() + 6);
  const end = date.toISOString().slice(0, 10);
  if (!dateOnly(end)) throw new Error('Вкажіть коректну дату початку тижня.');
  return { start, end };
}

export function reportPeriod(start, end) {
  if (!end) return reportWeek(start);
  if (!dateOnly(start) || !dateOnly(end) || end < start) {
    throw new Error('Вкажіть коректні межі періоду звіту.');
  }
  return { start, end };
}

function zonePath(id, zones) {
  const path = [];
  const visited = new Set();
  while (zones.has(id) && !visited.has(id)) {
    visited.add(id);
    const zone = zones.get(id);
    path.unshift(zone.name);
    id = zone.parent_id;
  }
  return path.join(' / ') || 'Без зони';
}

function lineAmount(quantity, rate) {
  if (quantity === null || quantity === undefined || quantity === '' ||
      rate === null || rate === undefined || rate === '') return null;
  // Match PostgreSQL round(quantity * rate * 100) on decimal half cents.
  function scaled(value,places){
    const parts=/^(\d{1,12})(?:\.(\d+))?$/.exec(String(value));
    if(!parts)return null;
    const fraction=(parts[2]??'').replace(/0+$/,'');
    return fraction.length>places?null:BigInt(parts[1]+fraction.padEnd(places,'0'));
  }
  const units=scaled(quantity,3),price=scaled(rate,2);
  if(units===null||price===null)return null;
  const cents=(units*price+500n)/1000n;
  return cents<=BigInt(Number.MAX_SAFE_INTEGER)?Number(cents):null;
}

export function frozenPublicationHeadings(operations, headings) {
  const index = new Map();
  let projectName;
  for (const row of headings) {
    const { operation_id: id, project_name: name, zone_label: zone } = row;
    if (!id || index.has(id) || typeof name !== 'string' || !name.trim() ||
        typeof zone !== 'string' || !zone.trim() || (projectName !== undefined && projectName !== name)) {
      throw new Error('Збережені заголовки публікації некоректні.');
    }
    projectName = name;
    index.set(id, zone);
  }
  if (operations.length !== index.size || operations.some(row => !index.has(row.operation_id))) {
    throw new Error('Збережені заголовки публікації недоступні.');
  }
  return {
    projectName,
    operations: operations.map(row => ({ ...row, zone_id: row.operation_id })),
    zones: [...index].map(([id, name]) => ({ id, name, parent_id: null })),
  };
}

export function buildPublishedClientReport(project, period, operations, zones, charges = []) {
  const ids = new Set();
  const work = operations.map(({ operation_id, zone_id, description, quantity, unit, subtotal }) => {
    if (!operation_id || ids.has(operation_id) || !Number.isSafeInteger(subtotal) || subtotal < 0 ||
        !Number.isFinite(Number(quantity)) || Number(quantity) <= 0) {
      throw new Error('Некоректний рядок опублікованої операції.');
    }
    ids.add(operation_id);
    return { id: operation_id, zone_id, description, quantity, unit, subtotal,
      work_date: period.end, status: 'owner_approved' };
  });
  const report = groupClientReport(project, period, work, zones, charges, row => row.subtotal);
  const publishedTotal = report.knownTotal + (report.chargeTotal ?? 0);
  if (!Number.isSafeInteger(publishedTotal)) throw new Error('Сума звіту перевищує допустимий діапазон.');
  return { ...report, publishedTotal };
}

export function buildClientReport(project, period, work, zones, charges = []) {
  return groupClientReport(project, period, work, zones, charges, row => lineAmount(row.quantity, approvedRate(row,'client')));
}

function groupClientReport(project, period, work, zones, charges, subtotalFor) {
  const zoneIndex = new Map(zones.map(zone => [zone.id, zone]));
  const groups = new Map();
  let knownTotal = 0;
  let unpricedCount = 0;
  for (const row of work) {
    if (!['owner_approved','volume_only'].includes(row.status) || !dateOnly(row.work_date) ||
        row.work_date < period.start || row.work_date > period.end) continue;
    const zone = zonePath(row.zone_id, zoneIndex);
    const subtotal = row.status==='volume_only' ? null : subtotalFor(row);
    if (subtotal === null) unpricedCount++;
    else {
      knownTotal += subtotal;
      if (!Number.isSafeInteger(knownTotal)) throw new Error('Сума робіт перевищує допустимий діапазон.');
    }
    if (!groups.has(zone)) groups.set(zone, []);
    groups.get(zone).push({
      id: row.id,
      date: row.work_date,
      description: String(row.description ?? ''),
      quantity: String(row.quantity ?? ''),
      unit: String(row.unit ?? ''),
      subtotal
    });
  }
  return { project: String(project), period, groups: [...groups], knownTotal, unpricedCount,
    ...(charges.length ? chargeLines(charges, period) : {}) };
}

export function readClientReportSnapshot(report, requestedStart) {
  const period = reportWeek(requestedStart);
  if (!report || typeof report.project !== 'string' ||
      report.period?.start !== period.start || report.period?.end !== period.end ||
      !Array.isArray(report.groups)) throw new Error('Некоректний збережений звіт.');
  let knownTotal = 0;
  let unpricedCount = 0;
  const groups = report.groups.map(group => {
    if (!Array.isArray(group) || typeof group[0] !== 'string' || !Array.isArray(group[1])) {
      throw new Error('Некоректний збережений звіт.');
    }
    return [group[0], group[1].map(row => {
      const { date, description, quantity, unit, subtotal } = row ?? {};
      if (!dateOnly(date) || date < period.start || date > period.end ||
          [description, quantity, unit].some(value => typeof value !== 'string') ||
          (subtotal !== null && (!Number.isSafeInteger(subtotal) || subtotal < 0))) {
        throw new Error('Некоректний рядок збереженого звіту.');
      }
      if (subtotal === null) unpricedCount++;
      else knownTotal += subtotal;
      return { date, description, quantity, unit, subtotal };
    })];
  });
  if (!Number.isSafeInteger(knownTotal) || report.knownTotal !== knownTotal || report.unpricedCount !== unpricedCount) {
    throw new Error('Підсумок збереженого звіту не збігається з рядками.');
  }
  return { project: report.project, period, groups, knownTotal, unpricedCount,
    ...(report.charges === undefined ? {} : chargeLines(report.charges, period)) };
}

const photoCaptions = new Map([
  ['before', 'До початку'],
  ['after', 'Після завершення'],
  ['hidden_before_close', 'Прихована робота перед закриттям'],
  ['hidden_recheck', 'Повторна перевірка перед закриттям']
]);

const photoCaptionKeys = new Map([
  ['before', 'workPhotos.before'], ['after', 'workPhotos.after'],
  ['hidden_before_close', 'workPhotos.beforeClose'], ['hidden_recheck', 'clientPrint.photoRecheckBeforeClose']
]);

export function clientPhotoCaption(stage, locale = 'uk') {
  const caption = photoCaptions.get(stage);
  return caption && locale !== 'uk' ? translateAppText(locale, photoCaptionKeys.get(stage)) : caption;
}

export function canAttachClientPhoto(projectId, photo) {
  if (!clientPhotoCaption(photo.stage) || typeof photo.storage_path !== 'string') return false;
  const prefix = projectId + '/' + photo.report_id + '/';
  return photo.storage_path.startsWith(prefix) &&
    /^[a-z0-9_-]+\.(jpg|jpeg|png|webp)$/i.test(photo.storage_path.slice(prefix.length));
}

function sectionSubtotal(rows, label) {
  const hasUnknown = rows.some(row => row.subtotal === null);
  return {
    label: hasUnknown ? label + ' (позиції із зазначеною ціною)' : label,
    cents: rows.reduce((total, row) => total + (row.subtotal ?? 0), 0)
  };
}

export function renderClientReport(doc, report, selectedPhotos = new Map(), selectedReceipts = [], locale = 'uk', { workTable = false } = {}) {
  if (workTable) requireFinalReport(report);
  const make = (tag, text) => {
    const node = doc.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const language = getAppLanguage(doc);
  const token = key => 'clientPrint.' + key;
  const fallback = (key, params) => translateAppText(locale,key,params);
  const ui = (tag, key, params) => {
    const node = make(tag);
    if (language) language.setText(node, token(key), params);
    else node.textContent = fallback(token(key), typeof params === 'function' ? params(fallback) : params);
    return node;
  };
  const valueLine = (tag, labelKey, cents, originalLabel) => ui(tag, 'amountLine', translate => ({
    name: labelKey ? translate(token(labelKey)) : originalLabel,
    message: amount.format(cents / 100),
  }));
  const fragment = doc.createDocumentFragment();
  fragment.append(
    ui('h1', report.customPeriod ? 'period' : 'week'),
    make('p', report.project),
    make('p', report.period.start + ' — ' + report.period.end)
  );
  if (report.financialBalance?.length) {
    const section = make('section');
    section.append(ui('h2','ledgerHeading',{date:report.period.end}));
    for (const row of report.financialBalance) {
      section.append(valueLine('p',clientFinancialBalanceLabelKey(row.label),row.cents,row.label));
    }
    fragment.append(section);
  }
  if(report.foreignPayments?.length){
    const section=make('section');
    section.append(ui('h2','paymentCurrency'));
    for(const row of report.foreignPayments){
      section.append(ui('p','paymentCurrencyRow',{date:row.date,name:row.original,message:row.booked}));
    }
    fragment.append(section);
  }
  const materials = (report.charges ?? []).filter(row => row.kind === 'material');
  const expenses = (report.charges ?? []).filter(row => row.kind !== 'material');
  function renderCharges(title, subtotal, rows) {
    if (!rows.length) return;
    const section = make('section');
    section.append(ui('h2', title));
    for (const row of rows) {
      section.append(ui('p','amountLine',translate=>({
        name:[row.date,translate(token(row.kind==='material' ? 'materials' : 'otherCharge'))].join(' · '),
        message:[row.description,...(row.unit ? [row.quantity + ' ' + row.unit,
          amount.format(row.unitPriceCents / 100) + ' / ' + row.unit] : []),amount.format(row.subtotal / 100)].join(' · '),
      })));
    }
    section.append(valueLine('strong',subtotal,rows.reduce((sum, row) => sum + row.subtotal, 0)));
    fragment.append(section);
  }
  renderCharges('materials', 'materialSubtotal', materials);
  if (report.groups.length) fragment.append(ui('h2', 'work'));
  if (!report.groups.length) fragment.append(ui('p', report.customPeriod ? 'noPeriod' : 'noWeek'));
  for (const [zone, rows] of report.groups) {
    const section = make('section');
    section.append(make('h2', zone));
    const table = workTable ? make('table') : null;
    let body;
    if (table) {
      table.className = 'client-print-works';
      const head = make('thead'), columns = make('tr');
      for (const key of ['workDescription','workPiecesVolume','workLinear','workArea','workOtherUnit','workLineTotal']) {
        const th = ui('th',key);
        th.scope = 'col';
        columns.append(th);
      }
      head.append(columns);
      body = make('tbody');
      table.append(head,body);
      section.append(table);
    }
    for (const row of rows) {
      const work = make(table ? 'td' : 'article');
      work.append(make('h3', row.description));
      if (table) work.append(make('span',row.date));
      else work.append(ui('p','workAmountLine',translate=>({date:row.date,quantity:row.quantity,unit:row.unit,
        message:row.subtotal===null ? translate(token('noPrice')) : amount.format(row.subtotal / 100)})));
      for (const { src, caption: originalCaption, stage } of selectedPhotos.get(row.id) ?? []) {
        const caption = clientPhotoCaption(stage, locale) ?? originalCaption;
        const figure = make('figure');
        const image = make('img');
        image.src = src;
        image.alt = caption;
        figure.append(image, make('figcaption', caption));
        work.append(figure);
      }
      if (table) {
        const line = make('tr');
        const unit = String(row.unit ?? '').trim().toLowerCase();
        const column = /^(?:шт\.?|pcs\.?|м[³3]|m[³3])$/u.test(unit) ? 0 :
          /^(?:м\s*\.\s*п\.?|m\s*\.\s*p\.?|пог\.?\s*м\.?|lin\.?\s*m\.?|lm)$/u.test(unit) ? 1 :
          /^(?:м[²2]|m[²2])$/u.test(unit) ? 2 : 3;
        line.append(work);
        for (let index = 0; index < 4; index++) {
          line.append(make('td',index === column ? [row.quantity,row.unit].filter(Boolean).join(' ') : ''));
        }
        line.append(row.subtotal === null ? ui('td','noPrice') : make('td',amount.format(row.subtotal / 100)));
        body.append(line);
      } else section.append(work);
    }
    const subtotal = sectionSubtotal(rows,'');
    section.append(valueLine('strong',rows.some(row=>row.subtotal===null) ? 'zoneSubtotalPriced' : 'zoneSubtotal',subtotal.cents));
    fragment.append(section);
  }
  if (report.groups.length) {
    fragment.append(valueLine('strong',report.unpricedCount ? 'workSubtotalPriced' : 'workSubtotal',report.knownTotal));
    if (report.unpricedCount) fragment.append(ui('p','workUnpriced',{count:report.unpricedCount}));
  }
  if (report.locationTotals === null) {
    fragment.append(ui('p','locationMissing'));
  } else if (report.locationTotals) {
    const { floors, rooms, missingFloors, missingRooms } = report.locationTotals;
    for (const [title, entries, missing] of [
      ['byFloor', floors, missingFloors],
      ['byRoom', rooms, missingRooms]
    ]) {
      const section = make('section');
      section.append(ui('h2', title));
      for (const entry of entries) section.append(make('p', entry.label + ' · ' + amount.format(entry.cents / 100)));
      if (missing) section.append(ui('p','unfrozenLocation',{count:missing}));
      fragment.append(section);
    }
  }
  if (report.workTypeTotals) {
    const section = make('section');
    section.append(ui('h2', 'byType'));
    for (const entry of report.workTypeTotals.entries) {
      section.append(make('p', entry.label + ' · ' + amount.format(entry.cents / 100)));
    }
    if (report.workTypeTotals.unclassified) {
      section.append(ui('p','unfrozenType',{count:report.workTypeTotals.unclassified}));
    }
    fragment.append(section);
  }
  renderCharges('extras', 'extraSubtotal', expenses);
  if (!report.unpricedCount && report.publishedTotal !== undefined && report.charges?.length) {
    fragment.append(valueLine('strong','totalPayable',report.publishedTotal));
  }
  if (selectedReceipts.length) {
    const section = make('section');
    section.append(ui('h2', 'receipts'));
    for (const { src, caption } of selectedReceipts) {
      if (typeof src !== 'string' || !src.startsWith('blob:')) continue;
      const image = make('img');
      image.src = src;
      image.alt = caption;
      const figure = make('figure');
      figure.append(image, make('figcaption', caption));
      section.append(figure);
    }
    fragment.append(section);
  }
  fragment.append(renderClientPurchasePlan(doc, report.purchasePlan ?? [], locale));
  return fragment;
}

function csvCell(value) {
  const text = String(value);
  const safe = /^[\t\r\n]|^[\s\uFEFF]*[=+@-]/.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export function clientReportRows(report, subtotalCell = value => value) {
  const rows = [['Об’єкт', report.customPeriod ? 'Початок періоду' : 'Початок тижня',
    report.customPeriod ? 'Кінець періоду' : 'Кінець тижня', 'Зона', 'Дата роботи',
    'Опис роботи', 'Кількість', 'Одиниця', 'Вартість, UAH', 'Підсумок, UAH']];
  const addSubtotal = (zone, { label, cents }, startRow) => rows.push([
    report.project, report.period.start, report.period.end, zone, '', label, '', '', '', subtotalCell(cents / 100, startRow, rows.length)
  ]);
  for (const row of report.financialBalance ?? []) {
    rows.push([report.project, report.period.start, report.period.end, 'Фінансовий баланс за журналом',
      report.period.end, row.label, '', '', '', row.cents / 100]);
  }
  for (const row of report.foreignPayments ?? []) {
    rows.push([report.project, report.period.start, report.period.end, 'Підтверджені оплати: оригінальна валюта',
      row.date,row.original+' · облік: '+row.booked+' (вже у балансі)','','','','']);
  }
  const firstBillableRow = rows.length + 1;
  const charges = report.charges ?? [];
  const hasUnitPrices = charges.some(row => row.unit);
  function addCharges(matchingRows, label) {
    if (!matchingRows.length) return;
    const start = rows.length + 1;
    for (const row of matchingRows) {
      rows.push([report.project, report.period.start, report.period.end, '', row.date,
        clientChargeLabels.get(row.kind) + ' · ' + row.description, row.quantity ?? '', row.unit ?? '', row.subtotal / 100, '',
        ...(hasUnitPrices ? [row.unitPriceCents === undefined ? '' : row.unitPriceCents / 100] : [])]);
    }
    addSubtotal('', { label, cents: matchingRows.reduce((sum, row) => sum + row.subtotal, 0) }, start);
  }
  addCharges(charges.filter(row => row.kind === 'material'), 'Разом матеріали');
  const firstWorkRow = rows.length + 1;
  for (const [zone, work] of report.groups) {
    const firstZoneRow = rows.length + 1;
    for (const row of work) {
      rows.push([report.project, report.period.start, report.period.end, zone, row.date,
        row.description, row.quantity, row.unit, row.subtotal === null ? '' : row.subtotal / 100, '']);
    }
    addSubtotal(zone, sectionSubtotal(work, 'Підсумок зони'), firstZoneRow);
  }
  if (report.groups.length) addSubtotal('', {
    label: report.unpricedCount ? 'Сума робіт із зазначеною ціною' : 'Разом роботи', cents: report.knownTotal
  }, firstWorkRow);
  addCharges(charges.filter(row => row.kind !== 'material'), 'Разом додаткові позиції');
  if (report.publishedTotal !== undefined && charges.length) {
    addSubtotal('', { label: 'Разом до оплати', cents: report.publishedTotal }, firstBillableRow);
  }
  if (hasUnitPrices) {
    rows[0].push('Ціна за одиницю, UAH');
    for (const row of rows) if (row.length === 10) row.push('');
  }
  return appendClientPurchasePlanRows(rows, report, report.purchasePlan ?? []);
}

export function clientReportXlsxRows(report) {
  requireFinalReport(report);
  const rows = clientReportRows(report, (value, firstRow, lastRow) =>
    firstRow > lastRow ? value : spreadsheetSum('I', firstRow, lastRow, value));
  for (const row of rows.slice(1)) {
    const quantity = row[6].trim();
    if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/iu.test(quantity) && Number.isFinite(Number(quantity))) {
      row[6] = Number(quantity);
    }
  }
  return rows;
}

export function clientReportCsv(report) {
  requireFinalReport(report);
  return '\uFEFF' + clientReportRows(report).map((row, index) => row.map((value, col) =>
    index && col >= 8 && typeof value === 'number' ? '"' + value.toFixed(2) + '"' : csvCell(value)
  ).join(',')).join('\r\n') + '\r\n';
}


export function clientLocationRows(totals, workTypes) {
  if (!totals?.floors.length && !totals?.rooms.length && !workTypes?.entries.length) return [];
  return [
    ['Рівень деталізації', 'Група', 'Сума робіт, UAH', 'Операцій без групування'],
    ...(totals?.floors ?? []).map(row => ['Поверх', row.label, row.cents / 100, '']),
    ...(totals?.missingFloors ? [['Поверх', 'Не зафіксовано', '', totals.missingFloors]] : []),
    ...(totals?.rooms ?? []).map(row => ['Приміщення', row.label, row.cents / 100, '']),
    ...(totals?.missingRooms ? [['Приміщення', 'Не зафіксовано', '', totals.missingRooms]] : []),
    ...(workTypes?.entries ?? []).map(row => ['Вид роботи', row.label, row.cents / 100, '']),
    ...(workTypes?.unclassified ? [['Вид роботи', 'Не зафіксовано', '', workTypes.unclassified]] : [])
  ];
}

export function clientLocationCsv(rows) {
  return '\uFEFF' + rows.map((row, index) => row.map((value, column) =>
    csvCell(index && column === 2 && typeof value === 'number' ? value.toFixed(2) : value)
  ).join(',')).join('\r\n') + '\r\n';
}
