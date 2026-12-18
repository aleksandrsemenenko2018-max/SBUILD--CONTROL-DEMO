import { getAppLanguage, translateAppText } from './app-language.js';
import { reportMonthRange } from './project-finance-chart.js';
import { todayInKyiv } from './timekeeping-payroll.js';

const columns = [
  ['charged_cents', 'companyLedger.charged'],
  ['paid_cents', 'companyLedger.paid'],
  ['advance_cents', 'companyLedger.advance'],
  ['refunded_cents', 'companyLedger.refunded'],
  ['transport_cents', 'companyLedger.transport'],
];
const currency = new Intl.NumberFormat('uk-UA', { style: 'currency', currency: 'UAH' });

export function companyLedgerTotals(rows) {
  const projectIds = new Set();
  const totals = Object.fromEntries(columns.map(([key]) => [key, 0n]));
  for (const row of rows) {
    if (row.currency !== 'UAH' || !row.project_id || projectIds.has(row.project_id)) throw new Error('Invalid ledger scope');
    projectIds.add(row.project_id);
    for (const [key] of columns) {
      const cents = row[key];
      if (typeof cents !== 'string' || !/^\d+$/.test(cents)) throw new Error('Invalid ledger value');
      totals[key] += BigInt(cents);
    }
  }
  return totals;
}

function amount(cents) {
  const fraction = String(cents % 100n).padStart(2, '0');
  return currency.formatToParts(cents / 100n).map(part => part.type === 'fraction' ? fraction : part.value).join('');
}

export function mountCompanyRecordedLedger(db, panel, getActor) {
  const form = panel.querySelector('form');
  const status = panel.querySelector('[role=status]');
  const result = panel.querySelector('[data-company-ledger-result]');
  const submit = form.querySelector('button');
  const language = getAppLanguage(panel.ownerDocument);
  function text(node, key) {
    if (language) language.setText(node, key);
    else node.textContent = translateAppText('uk', key);
  }
  function clearStatus() {
    if (language) language.setPlainText(status, '');
    else status.textContent = '';
  }
  const today = todayInKyiv();
  form.elements.from.value = today.slice(0, 8) + '01';
  form.elements.to.value = today;
  let owner;
  let revision = 0;

  function clearPeriod() {
    revision++;
    result.replaceChildren();
    clearStatus();
    submit.disabled = false;
  }

  function sync() {
    const actor = getActor();
    panel.hidden = !actor;
    if (actor === owner) return;
    owner = actor;
    panel.open = false;
    clearPeriod();
  }

  form.elements.from.addEventListener('input', clearPeriod);
  form.elements.to.addEventListener('input', clearPeriod);

  form.onsubmit = async event => {
    event.preventDefault();
    if (!getActor() || getActor() !== owner || submit.disabled) return;
    const actor = owner;
    const ticket = ++revision;
    const selectedFrom = form.elements.from.value, selectedTo = form.elements.to.value;
    const current = () => ticket === revision && getActor() === actor && panel.open &&
      form.elements.from.value === selectedFrom && form.elements.to.value === selectedTo;
    result.replaceChildren();
    submit.disabled = true;
    text(status, 'companyLedger.loading');
    try {
      const { from, to } = reportMonthRange(selectedFrom, selectedTo);
      const { data, error } = await db.rpc('sbuild_owner_company_ledger_period', { p_from: from, p_to: to }, { get: true });
      if (!current()) return;
      if (error || !Array.isArray(data)) throw new Error();
      if (!data.length) {
        text(status, 'companyLedger.empty');
        return;
      }
      const total = companyLedgerTotals(data);
      const doc = panel.ownerDocument;
      const table = doc.createElement('table');
      const title = doc.createElement('caption');
      text(title, 'companyLedger.caption');
      table.append(title);
      const header = table.createTHead().insertRow();
      for (const label of ['companyLedger.project', ...columns.map(([, key]) => key)]) {
        const cell = doc.createElement('th');
        cell.scope = 'col';
        text(cell, label);
        header.append(cell);
      }
      function rowHeading(line, label, translate = false) {
        const cell = doc.createElement('th');
        cell.scope = 'row';
        if (translate) text(cell, label);
        else cell.textContent = label;
        line.append(cell);
      }
      const body = table.createTBody();
      for (const row of data) {
        const line = body.insertRow();
        rowHeading(line, row.project_name);
        for (const [key] of columns) line.insertCell().textContent = amount(BigInt(row[key]));
      }
      const bottom = table.createTFoot().insertRow();
      rowHeading(bottom, 'companyLedger.total', true);
      for (const [key] of columns) bottom.insertCell().textContent = amount(total[key]);
      result.append(table);
      clearStatus();
    } catch {
      if (current()) text(status, 'companyLedger.error');
    } finally {
      if (ticket === revision) submit.disabled = false;
    }
  };
  panel.ontoggle = () => {
    if (!panel.open) clearPeriod();
  };
  return { sync, invalidate({ kind, occurredOn }) {
    if (!panel.open || !owner || getActor() !== owner) return;
    const reversal = kind === 'reversal';
    if (!reversal && (!/^\d{4}-\d{2}-\d{2}$/.test(occurredOn) ||
      occurredOn < form.elements.from.value || occurredOn > form.elements.to.value)) return;
    clearPeriod();
    text(status, reversal ? 'companyLedger.reversalRefresh' : 'companyLedger.entryRefresh');
  } };
}
