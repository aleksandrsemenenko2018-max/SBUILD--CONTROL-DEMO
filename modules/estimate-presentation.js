const labels = {
  uk: { evidence:'Деталі та підстави обсягів', recap:'Зведення кошторису', works:'Роботи', materials:'Матеріали',
    unassigned:'Без підтвердженого приміщення', section:'Розділ', known:'Сума оцінених позицій', missing:'Без розцінки',
    subtotal:'Підсумок розділу', total:'Усього оцінених позицій', number:'№', position:'Позиція', unit:'Одиниця',
    qty:'Кількість', price:'Розцінка', amount:'Сума', room:'Приміщення' },
  ru: { evidence:'Детали и основания объёмов', recap:'Сводка сметы', works:'Работы', materials:'Материалы',
    unassigned:'Без подтверждённого помещения', section:'Раздел', known:'Сумма оценённых позиций', missing:'Без расценки',
    subtotal:'Итог раздела', total:'Всего оценённых позиций', number:'№', position:'Позиция', unit:'Единица',
    qty:'Количество', price:'Расценка', amount:'Сумма', room:'Помещение' },
  en: { evidence:'Details and quantity sources', recap:'Estimate summary', works:'Work', materials:'Materials',
    unassigned:'No confirmed room', section:'Section', known:'Total of priced items', missing:'Unpriced items',
    subtotal:'Section subtotal', total:'Total of priced items', number:'No.', position:'Item', unit:'Unit',
    qty:'Quantity', price:'Unit price', amount:'Amount', room:'Room' },
};

function priced(rows) {
  let cents = 0, count = 0;
  for (const { amount } of rows) {
    if (amount === null) continue;
    const value = Math.round(amount * 100);
    if (!Number.isSafeInteger(value) || !Number.isSafeInteger(cents + value)) {
      throw Error('Estimate subtotal is outside the supported range.');
    }
    cents += value;
    count++;
  }
  return [count ? cents / 100 : '', rows.length - count];
}

// Accept only output from buildReviewedEstimate for the already selected audience.
export function buildEstimatePresentation(estimate, locale = 'uk') {
  const l = labels[locale] ?? labels.uk;
  const recap = { title:l.recap, header:[l.section,l.known,l.missing], rows:[] };
  const details = [];
  let number = 0;
  for (const [kind, title] of [['work',l.works],['material',l.materials]]) {
    const selected = estimate.filter(row => row.kind === kind);
    if (!selected.length) continue;
    recap.rows.push([title, ...priced(selected)]);
    const rooms = new Map();
    for (const row of selected) {
      const key = typeof row.roomSource === 'string' && row.roomSource.trim() &&
        typeof row.roomLabel === 'string' && row.roomLabel.trim() ? row.roomLabel.trim() : '';
      if (!rooms.has(key)) rooms.set(key,[]);
      rooms.get(key).push(row);
    }
    for (const [room, group] of rooms) {
      const [known, missing] = priced(group);
      details.push({
        title:title + ' · ' + (room || l.unassigned),
        header:[l.number,l.position,l.unit,l.qty,l.price,l.amount],
        rows:group.map(row => [++number,row.label,row.unit,row.quantity,row.rate ?? '',row.amount ?? '']),
        note:missing ? [l.known,known,l.missing,missing] : [l.subtotal,known],
      });
    }
  }
  recap.rows.push([l.total,...priced(estimate)]);
  return { evidence:l.evidence, recap, details };
}

export function renderEstimatePresentation(doc, presentation) {
  const fragment = doc.createDocumentFragment();
  for (const section of [presentation.recap,...presentation.details]) {
    const block = doc.createElement('section');
    const heading = doc.createElement('h2');
    heading.textContent = section.title;
    const table = doc.createElement('table');
    const head = table.createTHead().insertRow();
    for (const value of section.header) {
      const th = doc.createElement('th');
      th.scope = 'col';
      th.textContent = value;
      head.append(th);
    }
    const body = table.createTBody();
    const tail = section.note && section.rows.length ? table.createTBody() : null;
    if (tail) tail.setAttribute('data-estimate-print-section-tail','');
    for (const [index, values] of section.rows.entries()) {
      const host = tail && index === section.rows.length - 1 ? tail : body;
      const row = host.insertRow();
      for (const value of values) row.insertCell().textContent = value;
    }
    if (tail) {
      const note = tail.insertRow().insertCell();
      note.colSpan = section.header.length;
      note.textContent = section.note.filter(value => value !== '').join(' · ');
    }
    block.append(heading,table);
    fragment.append(block);
  }
  return fragment;
}
