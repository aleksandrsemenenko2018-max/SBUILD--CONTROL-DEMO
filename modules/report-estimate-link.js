import { mountEstimateFixedWorkerRate } from './estimate-fixed-worker-rate.js';
export function mountReportEstimateLink(db, panel, getScope, applyRate = () => {}) {
  const loadButton = panel.querySelector('[data-load-estimate-items]');
  const field = panel.querySelector('[data-estimate-item-field]');
  const select = panel.querySelector('[data-estimate-item]');
  const status = panel.querySelector('[data-estimate-item-status]');
  let revision = 0;
  let loaded;
  let items = new Map();
  const fixedRate = mountEstimateFixedWorkerRate(db, panel, () => {
    const selected = items.get(select.value);
    return selected && matches(loaded) ? { ...getScope(), item: selected.id } : null;
  }, applyRate);
  select.addEventListener('change', fixedRate.sync);

  function reset() {
    revision++;
    fixedRate.reset();
    loaded = null;
    items.clear();
    field.hidden = true;
    loadButton.disabled = false;
    select.replaceChildren();
    status.textContent = '';
  }

  function matches(earlier) {
    const now = getScope();
    return earlier?.actor && earlier.actor === now.actor && earlier.project === now.project && earlier.zone === now.zone;
  }

  loadButton.onclick = async () => {
    reset();
    const scoped = getScope();
    if (!scoped.actor || !scoped.project) {
      status.textContent = 'Спочатку оберіть об’єкт.';
      return;
    }
    const request = revision;
    loadButton.disabled = true;
    status.textContent = 'Завантажуємо кошторис…';
    try {
      const { data, error } = await db.rpc('sbuild_list_report_estimate_items', {
        p_project_id: scoped.project, p_zone_id: scoped.zone,
      });
      if (request !== revision) return;
      if (!matches(scoped)) { reset(); return; }
      if (error || !Array.isArray(data)) throw new Error('Estimate lines unavailable');
      loaded = scoped;
      items = new Map(data.map(item => [item.id, item]));
      select.replaceChildren(new Option('Без прив’язки', ''), ...data.map(item =>
        new Option(`${item.description} · ${item.unit} · ${item.id.slice(-8)}`, item.id)));
      field.hidden = !data.length;
      status.textContent = data.length ? '' : 'Для цієї зони немає доступних позицій.';
    } catch {
      if (request === revision) status.textContent = 'Не вдалося завантажити позиції кошторису.';
    } finally {
      if (request === revision) loadButton.disabled = false;
    }
  };

  function dataFor(units) {
    if (!select.value) return {};
    const chosen = items.get(select.value);
    if (!chosen || !matches(loaded)) throw new Error('Оновіть позиції кошторису для поточної зони.');
    if (units.length !== 1 || units[0] !== chosen.unit) {
      throw new Error('Для вибраної позиції подайте один обсяг з її одиницею виміру.');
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
      throw Error('Оновіть позиції кошторису для вибраної зони.');
    }
    return { estimate_item_id: item.id, catalog_id: item.catalog_id };
  }

  return { reset, dataFor, previewOptions, dataForChoice };
}
