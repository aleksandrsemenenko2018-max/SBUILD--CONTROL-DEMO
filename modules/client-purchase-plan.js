import { getAppLanguage, translateAppText, localizedUi } from './app-language.js';

const title = 'Заплановані закупівлі';
const disclosure = 'До суми звіту не входять.';
const fields = new Set(['description', 'quantity', 'unit', 'planned_on']);

function dateOnly(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00Z');
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

export function normalizeClientPurchasePlan(items) {
  if (!Array.isArray(items) || items.length > 25) throw Error('Некоректний план закупівель.');
  return items.map(item => {
    if (!item || Object.keys(item).some(key => !fields.has(key))) throw Error('Некоректні поля закупівлі.');
    const { description, quantity, unit, planned_on = null } = item;
    const amount = String(quantity ?? '');
    if (typeof description !== 'string' || !description.trim() || description.trim().length > 160 ||
        typeof unit !== 'string' || !unit.trim() || unit.trim().length > 24 ||
        !/^\d{1,9}(?:\.\d{1,6})?$/.test(amount) || Number(amount) <= 0 ||
        (planned_on !== null && !dateOnly(planned_on))) {
      throw Error('Вкажіть назву, кількість і одиницю запланованої закупівлі.');
    }
    return { description: description.trim(), quantity: amount, unit: unit.trim(), planned_on };
  });
}

export function renderClientPurchasePlan(doc, items, locale = 'uk') {
  if (!items.length) return doc.createDocumentFragment();
  const section = doc.createElement('section');
  const i18n = getAppLanguage(doc);
  const add = (tag, value, key) => {
    const node = doc.createElement(tag);
    if (key && i18n) i18n.setText(node,key);
    else node.textContent = key ? translateAppText(locale,key) : value;
    section.append(node);
  };
  add('h2',title,'clientPrint.purchasePlanTitle');
  add('p',disclosure,'clientPrint.purchasePlanDisclosure');
  for (const item of items) {
    add('p', [item.planned_on, item.description, item.quantity + ' ' + item.unit].filter(Boolean).join(' · '));
  }
  return section;
}

// Append after all billable sections and their subtotal formula ranges.
export function appendClientPurchasePlanRows(rows, report, items) {
  if (!items.length) return rows;
  const width = rows[0].length;
  const row = (date, description, quantity = '', unit = '') => {
    const cells = [report.project, report.period.start, report.period.end, '', date, description, quantity, unit];
    return cells.concat(Array(width - cells.length).fill(''));
  };
  rows.push(row('', title + ' · ' + disclosure));
  for (const item of items) rows.push(row(item.planned_on ?? '', item.description, item.quantity, item.unit));
  return rows;
}

export function mountClientPurchasePlanEditor(panel, { publish, onSaved }) {
  const ui = localizedUi(panel.ownerDocument, 'clientPurchasePlanEditor');
  const form = panel.querySelector('form');
  const rows = form.querySelector('[data-plan-rows]');
  const template = form.querySelector('template');
  const status = form.querySelector('[data-plan-status]');
  const add = form.querySelector('[data-plan-add]');
  const submit = form.querySelector('[type=submit]');
  let context = null;
  let pending = false;
  const sync = () => {
    add.disabled = pending || rows.children.length >= 25;
    submit.disabled = pending || !rows.children.length;
    for (const fieldset of rows.children) fieldset.disabled = pending;
  };
  function addRow() {
    const row = template.content.firstElementChild.cloneNode(true);
    row.querySelector('[data-plan-remove]').onclick = () => { row.remove(); sync(); };
    rows.append(row);
    const language = getAppLanguage(panel.ownerDocument);
    if (language) for (const leaf of row.querySelectorAll('[data-i18n]')) {
      language.setText(leaf, leaf.getAttribute('data-i18n'));
    }
    sync();
  }
  function reset() {
    context = null;
    pending = false;
    panel.hidden = true;
    panel.open = false;
    rows.replaceChildren();
    form.reset();
    ui.clear(status);
  }
  add.onclick = addRow;
  form.onsubmit = async event => {
    event.preventDefault();
    if (!context || pending || !form.elements.approved.checked) return;
    const selected = context;
    pending = true;
    sync();
    try {
      const items = normalizeClientPurchasePlan(Array.from(rows.children, row => {
        const value = name => row.querySelector('[name=' + name + ']').value;
        return { description: value('description'), quantity: value('quantity').trim().replace(',', '.'),
          unit: value('unit'), planned_on: value('planned_on') || null };
      }));
      await publish(selected, items);
      if (context === selected) await onSaved();
    } catch (error) {
      if (context === selected) {
        if (error.message) ui.plain(status, error.message);
        else ui.text(status, 'unpublished');
      }
    } finally {
      if (context === selected) { pending = false; sync(); }
    }
  };
  return {
    reset,
    open(next) {
      reset();
      context = next;
      panel.hidden = false;
      addRow();
    }
  };
}
