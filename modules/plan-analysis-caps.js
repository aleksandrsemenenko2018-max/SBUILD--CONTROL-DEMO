import { localizedUi } from './app-language.js';

const isCount = value => (
  (typeof value === 'number' || (typeof value === 'string' && /^\d+$/.test(value))) &&
  Number.isSafeInteger(Number(value)) && Number(value) >= 0
);
const isCap = (value, max) => Number.isInteger(value) && value >= 0 && value <= max;

export function mountPlanAnalysisCaps(db, panel, getActor) {
  const ui = localizedUi(panel.ownerDocument, 'analysisCaps');
  const form = panel.querySelector('form');
  const status = panel.querySelector('[role=status]');
  const counts = panel.querySelector('[data-plan-analysis-counts]');
  const save = form.querySelector('button[type=submit]');
  let active;
  let revision = 0;
  let busy = false;

  function setBusy(pending) {
    busy = pending;
    save.disabled = pending;
    form.elements.deployment.disabled = pending;
    form.elements.personal.disabled = pending;
  }

  function sync() {
    const actor = getActor();
    panel.hidden = !actor;
    if (actor === active) return;
    active = actor;
    revision++;
    setBusy(false);
    panel.open = false;
    form.reset();
    form.hidden = true;
    ui.clear(status);
    ui.clear(counts);
  }

  async function update(settings) {
    const actor = active;
    if (!actor || getActor() !== actor || !panel.open || busy) return;
    const ticket = ++revision;
    const current = () => ticket === revision && getActor() === actor && panel.open;
    setBusy(true);
    ui.text(status, settings ? 'saving' : 'loading');
    try {
      const { data, error } = settings
        ? await db.rpc('sbuild_set_plan_analysis_caps', settings)
        : await db.rpc('sbuild_get_plan_analysis_caps', {}, { get: true });
      if (!current()) return;
      const row = Array.isArray(data) && data.length === 1 ? data[0] : null;
      if (error || !row || !isCap(row.deployment_cap, 30) || !isCap(row.actor_cap, 3) ||
          !isCount(row.deployment_reserved) || !isCount(row.actor_reserved) ||
          Number(row.actor_reserved) > Number(row.deployment_reserved) ||
          (settings && (row.deployment_cap !== settings.p_deployment_cap || row.actor_cap !== settings.p_actor_cap))) {
        throw error || new Error();
      }
      form.elements.deployment.value = String(row.deployment_cap);
      form.elements.personal.value = String(row.actor_cap);
      ui.text(counts, row.deployment_cap === 0 || row.actor_cap === 0 ? 'pausedCounts' : 'counts',
        { count: row.deployment_reserved, message: row.actor_reserved });
      form.hidden = false;
      if (settings) ui.text(status, 'saved');
      else ui.clear(status);
    } catch {
      if (current()) ui.text(status, 'unconfirmed');
    } finally {
      if (ticket === revision) setBusy(false);
    }
  }
  panel.ontoggle = () => {
    if (panel.open) void update();
    else {
      revision++;
      setBusy(false);
      form.hidden = true;
      ui.clear(counts);
    }
  };
  form.onsubmit = event => {
    event.preventDefault();
    if (!form.checkValidity()) return;
    void update({ p_deployment_cap: form.elements.deployment.valueAsNumber, p_actor_cap: form.elements.personal.valueAsNumber });
  };
  return { sync };
}
