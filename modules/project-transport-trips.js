import { localizedUi, financeAdjustmentErrorKey } from './app-language.js';
import { parseLedgerAmount } from './project-finance-ledger.js';
import { todayInKyiv } from './timekeeping-payroll.js';

const currency = new Intl.NumberFormat('uk-UA', { style: 'currency', currency: 'UAH' });
const historyTable = 'sbuild_project_transport_history';
const historyFields = 'ledger_entry_id,from_project_id,to_project_id,charge_project_id,amount_cents,occurred_on,description,reversed';

function fill(select, options, placeholder) {
  const previous = select.value;
  select.replaceChildren(placeholder, ...options.map(project => new Option(project.name, project.id)));
  if (options.some(project => project.id === previous)) select.value = previous;
}

export function mountProjectTransportTrips({ sb, panel, getState, getProjectId }) {
  const ui = localizedUi(panel.ownerDocument, 'transportTrips');
  panel.innerHTML = `
    <summary data-i18n="transportTrips.title">Переїзди між об’єктами</summary>
    <form id="projectTransportTripsForm">
      <fieldset disabled>
        <label><span data-i18n="transportTrips.from">Звідки</span><select name="origin" required></select></label>
        <label><span data-i18n="transportTrips.to">Куди</span><select name="destination" required></select></label>
        <label><span data-i18n="transportTrips.charge">Віднести витрату на об’єкт</span><select name="charged" required></select></label>
        <label><span data-i18n="transportTrips.date">Дата поїздки</span><input name="occurredOn" type="date" required></label>
        <label><span data-i18n="transportTrips.amount">Сума, грн</span><input name="amount" inputmode="decimal" required></label>
        <label><span data-i18n="transportTrips.description">Опис</span><input name="description" maxlength="240" required></label>
        <button type="submit" data-i18n="transportTrips.submit">Записати переїзд</button>
      </fieldset>
    </form>
    <p id="projectTransportTripsStatus" role="status"></p>
    <ul id="projectTransportTripsHistory"></ul>
  `;
  for (const node of panel.querySelectorAll('[data-i18n]')) {
    ui.text(node, node.getAttribute('data-i18n').split('.')[1]);
  }
  const form = panel.querySelector('form');
  const fieldset = form.querySelector('fieldset');
  const { origin, destination, charged, occurredOn, amount, description } = form.elements;
  const status = panel.querySelector('[role=status]');
  const history = panel.querySelector('ul');
  const pending = new Map();
  const inFlight = new Set();
  const lockedScopes = new Set();
  let scope = null;

  function activeOwner() {
    const { user, profile } = getState();
    return profile?.active && profile.role === 'owner' ? user?.id : null;
  }

  function isCurrent(expected) {
    return scope === expected && expected.actor === activeOwner() &&
      expected.project === getProjectId() && panel.open;
  }

  function updateChargedProjects() {
    const endpoints = new Set([origin.value, destination.value]);
    fill(charged, [...(scope?.projects.values() ?? [])].filter(project => endpoints.has(project.id)),
      ui.option('expense'));
  }

  function clearView() {
    scope = null;
    fieldset.disabled = true;
    history.replaceChildren();
    ui.clear(status);
  }

  function reset() {
    clearView();
    pending.clear();
    panel.open = false;
    panel.hidden = true;
    form.reset();
    origin.replaceChildren();
    destination.replaceChildren();
    charged.replaceChildren();
  }

  async function refresh() {
    const previous = scope;
    const actor = activeOwner();
    const project = getProjectId();
    if (previous && previous.actor === actor && previous.project === project && panel.open
      && lockedScopes.has(actor + ':' + project)) return;
    clearView();
    panel.hidden = !actor;
    if (!actor || !panel.open || !project) return;
    const projects = new Map((getState().projects || []).map(item => [item.id, item]));
    if (!projects.has(project)) return;
    const expected = { actor, project, projects };
    scope = expected;

    const changed = previous?.project !== project || previous.actor !== actor;
    if (changed) {
      form.reset();
      fill(origin, [...projects.values()], ui.option('origin'));
      fill(destination, [...projects.values()], ui.option('destination'));
      origin.value = project;
      destination.value = '';
      charged.value = '';
      occurredOn.value = todayInKyiv();
      updateChargedProjects();
    }
    ui.text(status, 'loading');
    try {
      const { data, error } = await sb.from(historyTable).select(historyFields)
        .or('from_project_id.eq.' + project + ',to_project_id.eq.' + project)
        .order('occurred_on', { ascending: false })
        .order('recorded_at', { ascending: false })
        .order('ledger_entry_id', { ascending: false }).limit(100);
      if (!isCurrent(expected)) return;
      if (error) throw error;
      const rows = (data || []).filter(row => row.from_project_id === project || row.to_project_id === project);
      history.replaceChildren(...rows.map(row => renderTrip(row, expected)));
      if (projects.size < 2) ui.text(status, 'pair');
      else if (!rows.length) ui.text(status, 'empty');
      else ui.clear(status);
      fieldset.disabled = projects.size < 2;
    } catch {
      if (isCurrent(expected)) ui.text(status, 'error');
    }
  }

  async function save(expected, rpc, fields) {
    if (!isCurrent(expected) || fieldset.disabled) return;
    const signature = JSON.stringify([expected.actor, rpc, fields]);
    const lock = expected.actor + ':' + expected.project;
    if (inFlight.has(signature) || lockedScopes.has(lock)) return;
    const operation = pending.get(signature) ?? crypto.randomUUID();
    pending.set(signature, operation);
    inFlight.add(signature);
    lockedScopes.add(lock);
    fieldset.disabled = true;
    ui.text(status, 'saving');
    try {
      const { data, error } = await sb.rpc(rpc, { p_id: operation, ...fields });
      if (error || data !== operation) throw new Error('Unconfirmed transport entry');
      pending.delete(signature);
      if (!isCurrent(expected)) return;
      if (rpc === 'sbuild_record_inter_project_transport') {
        amount.value = '';
        description.value = '';
      }
      lockedScopes.delete(lock);
      panel.dispatchEvent(new Event('sbuild:transport-changed', { bubbles: true }));
      await refresh();
    } catch {
      if (isCurrent(expected)) {
        ui.text(status, 'retry');
        fieldset.disabled = false;
      }
    } finally {
      inFlight.delete(signature);
      lockedScopes.delete(lock);
    }
  }

  function renderTrip(row, expected) {
    const item = document.createElement('li');
    const description = document.createElement('span');
    ui.text(description, 'trip', translate => {
      const name = id => expected.projects.get(id)?.name || translate('transportTrips.missing');
      return {
        date: row.occurred_on, start: name(row.from_project_id), end: name(row.to_project_id),
        project: name(row.charge_project_id), message: currency.format(Number(row.amount_cents) / 100),
        description: row.description,
      };
    });
    item.append(description);
    if (row.reversed) {
      const state = document.createElement('span');
      ui.text(state, 'reversed');
      item.append(state);
      return item;
    }
    const reverse = document.createElement('button');
    reverse.type = 'button';
    ui.text(reverse, 'reverse');
    reverse.onclick = async () => {
      if (!isCurrent(expected) || fieldset.disabled) return;
      const reason = window.prompt(ui.translate('prompt'))?.trim();
      if (!reason) return;
      if (reason.length > 240) {
        ui.text(status, 'length');
        return;
      }
      await save(expected, 'sbuild_record_project_finance_entry', {
        p_project_id: row.charge_project_id, p_kind: 'reversal', p_amount_cents: null,
        p_occurred_on: todayInKyiv(), p_description: reason, p_reverses_entry_id: row.ledger_entry_id,
      });
    };
    item.append(' ', reverse);
    return item;
  }

  origin.onchange = destination.onchange = updateChargedProjects;
  form.onsubmit = event => {
    event.preventDefault();
    if (!scope || !isCurrent(scope) || fieldset.disabled) return;
    try {
      const endpoints = [origin.value, destination.value];
      if (endpoints[0] === endpoints[1] || !endpoints.every(id => scope.projects.has(id)) ||
        !endpoints.includes(scope.project) || !endpoints.includes(charged.value)) {
        return ui.text(status, 'invalid');
      }
      if (!occurredOn.value || !description.value.trim()) return ui.text(status, 'required');
      void save(scope, 'sbuild_record_inter_project_transport', {
        p_from_project_id: endpoints[0], p_to_project_id: endpoints[1], p_charge_project_id: charged.value,
        p_amount_cents: parseLedgerAmount(amount.value), p_occurred_on: occurredOn.value,
        p_description: description.value.trim(),
      });
    } catch (error) {
      const key = financeAdjustmentErrorKey(error);
      if (key === 'unknown') ui.plain(status, error.message);
      else localizedUi(panel.ownerDocument, 'financeAdjustment').text(status, key);
    }
  };

  panel.addEventListener('toggle', refresh);
  reset();
  return { refresh, reset };
}
