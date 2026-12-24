import { localizedUi } from './app-language.js';
import { listMeasureOperationChoices } from './work-catalog.js';
import { mountEstimateFixedWorkerRate } from './estimate-fixed-worker-rate.js';
export function mountReportEstimateLink(db, panel, getScope, applyRate = () => {}) {
  const ui = localizedUi(panel.ownerDocument, 'reportLink');
  const loadButton = panel.querySelector('[data-load-estimate-items]');
  const field = panel.querySelector('[data-estimate-item-field]');
  const select = panel.querySelector('[data-estimate-item]');
  const status = panel.querySelector('[data-estimate-item-status]');
  const operation = panel.querySelector('[data-estimate-operation]');
  const operationOpen = panel.querySelector('[data-load-estimate-operation]');
  const operationSelect = panel.querySelector('[data-estimate-operation-options]');
  const operationSave = panel.querySelector('[data-save-estimate-operation]');
  const operationStatus = panel.querySelector('[data-estimate-operation-status]');
  function showOperationControl(node, visible) {
    if (!node) return;
    node.hidden = !visible;
    node.classList.toggle('hidden', !visible);
  }
  let operationRevision = 0;
  let operationRequest = null;
  let revision = 0;
  let loaded;
  let items = new Map();
  const fixedRate = mountEstimateFixedWorkerRate(db, panel, () => {
    const selected = items.get(select.value);
    return selected && matches(loaded) ? { ...getScope(), item: selected.id } : null;
  }, applyRate);
  select.addEventListener('change', fixedRate.sync);

  function clearOperation() {
    ++operationRevision;
    operationRequest = null;
    showOperationControl(operation, false);
    showOperationControl(operationSelect, false);
    showOperationControl(operationSave, false);
    if (operationStatus) ui.clear(operationStatus);
  }

  function selectionChanged() {
    clearOperation();
    showOperationControl(operationOpen, items.has(select.value));
  }
  select.addEventListener('change', selectionChanged);

  if (operationOpen) operationOpen.onclick = async () => {
    selectionChanged();
    const item = items.get(select.value), scope = getScope(), ticket = operationRevision;
    if (!item || !matches(loaded)) return;
    const current = () => operationRevision === ticket && select.value === item.id && matches(scope);
    showOperationControl(operation, true);
    ui.text(operationStatus, 'reading');
    try {
      const { data, error } = await db.rpc('sbuild_list_estimate_operations', {
        p_project_id: scope.project, p_zone_id: scope.zone,
      });
      if (!current()) return;
      if (error || !Array.isArray(data)) throw Error();
      const mapped = data.find(row => row.estimate_item_id === item.id);
      if (mapped) { ui.plain(operationStatus, mapped.operation_label); return; }
      ui.text(operationStatus, 'unmapped');
      if (scope.role !== 'owner') return;
      const choices = listMeasureOperationChoices(item.unit);
      if (!choices.length) return;
      operationSelect.replaceChildren(ui.option('choose'),
        ...choices.map(choice => new Option(choice.label,choice.key)));
      showOperationControl(operationSelect, true);
      showOperationControl(operationSave, true);
      operationRequest = { item, scope, current };
    } catch {
      if (current()) ui.text(operationStatus, 'readError');
    }
  };

  if (operationSave) operationSave.onclick = async () => {
    const sent = operationRequest, key = operationSelect.value;
    if (!sent?.current() || !key || operationSave.disabled || getScope().role !== 'owner') return;
    operationSave.disabled = true;
    try {
      const { data, error } = await db.rpc('sbuild_link_estimate_operation', {
        p_project_id: sent.scope.project, p_estimate_item_id: sent.item.id, p_operation_key: key,
      });
      if (!sent.current()) return;
      if (error || data !== sent.item.id) throw Error();
      ui.text(operationStatus, 'linked', { name: listMeasureOperationChoices(sent.item.unit).find(x => x.key === key).label });
      showOperationControl(operationSelect, false);
      showOperationControl(operationSave, false);
      operationRequest = null;
    } catch {
      if (sent.current()) ui.text(operationStatus, 'linkError');
    } finally { operationSave.disabled = false; }
  };

  function reset() {
    clearOperation();
    showOperationControl(operationOpen, false);
    revision++;
    fixedRate.reset();
    loaded = null;
    items.clear();
    field.hidden = true;
    loadButton.disabled = false;
    select.disabled = false;
    select.replaceChildren();
    ui.clear(status);
  }

  function matches(earlier) {
    const now = getScope();
    return earlier?.actor && earlier.actor === now.actor && earlier.project === now.project && earlier.zone === now.zone;
  }

  function unavailableChoice(id) {
    const missing = ui.option('missing', id);
    missing.disabled = true;
    select.add(missing);
    select.value = id;
  }

  loadButton.onclick = async () => {
    const previous = matches(loaded) ? select.value : '';
    reset();
    const scoped = getScope();
    if (!scoped.actor || !scoped.project) {
      ui.text(status, 'project');
      return;
    }
    const request = revision;
    if (previous) {
      // Keep an explicit link fail-closed until a same-zone read verifies it.
      // Erasing it here would permit the report to be submitted unlinked.
      loaded = scoped;
      select.add(ui.option('none'));
      unavailableChoice(previous);
      field.hidden = false;
      select.disabled = true;
    }
    loadButton.disabled = true;
    ui.text(status, 'loading');
    try {
      const { data, error } = await db.rpc('sbuild_list_report_estimate_items', {
        p_project_id: scoped.project, p_zone_id: scoped.zone,
      });
      if (request !== revision) return;
      if (!matches(scoped)) { reset(); return; }
      if (error || !Array.isArray(data)) throw new Error('Estimate lines unavailable');
      loaded = scoped;
      items = new Map(data.map(item => [item.id, item]));
      select.replaceChildren(ui.option('none'), ...data.map(item =>
        new Option(`${item.description} · ${item.unit} · ${item.id.slice(-8)}`, item.id)));
      if (previous) {
        if (items.has(previous)) select.value = previous;
        else unavailableChoice(previous);
      }
      field.hidden = !data.length && !previous;
      if (previous && !items.has(previous)) ui.text(status, 'unavailable');
      else if (!data.length) ui.text(status, 'empty');
      else ui.clear(status);
      selectionChanged();
      fixedRate.sync();
    } catch {
      if (request === revision) ui.text(status, 'error');
    } finally {
      if (request === revision) loadButton.disabled = select.disabled = false;
    }
  };

  function dataFor(units) {
    if (!select.value) return {};
    const chosen = items.get(select.value);
    if (!chosen || !matches(loaded)) throw new Error(ui.translate('refresh'));
    if (units.length !== 1 || units[0] !== chosen.unit) {
      throw new Error(ui.translate('unit'));
    }
    return { estimate_item_id: chosen.id, catalog_id: chosen.catalog_id };
  }

  function previewOptions() {
    if (!matches(loaded)) return [];
    return [...items.values()].map(item => ({
      id: item.id, name: item.description, unit: item.unit,
      project_id: loaded.project, zone_id: loaded.zone
    }));
  }

  function dataForChoice(id, unit, zoneId) {
    if (!id) return {};
    const item = items.get(id);
    if (!item || !matches(loaded) || item.unit !== unit || loaded.zone !== zoneId) {
      throw Error(ui.translate('zone'));
    }
    return { estimate_item_id: item.id, catalog_id: item.catalog_id };
  }

  selectionChanged();
  return { reset, dataFor, previewOptions, dataForChoice };
}
