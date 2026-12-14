export function mountPlanAnalysisCaps(db, panel, getActor) {
  const form = panel.querySelector('form');
  const status = panel.querySelector('[role=status]');
  const counts = panel.querySelector('[data-plan-analysis-counts]');
  const save = form.querySelector('button[type=submit]');
  let active;
  let revision = 0;
  let busy = false;

  function sync() {
    const actor = getActor();
    panel.hidden = !actor;
    if (actor === active) return;
    active = actor;
    revision++;
    busy = false;
    panel.open = false;
    form.reset();
    form.hidden = true;
    save.disabled = false;
    status.textContent = '';
    counts.textContent = '';
  }

  async function update(settings) {
    const actor = active;
    if (!actor || getActor() !== actor || !panel.open || busy) return;
    const ticket = ++revision;
    const current = () => ticket === revision && getActor() === actor && panel.open;
    busy = true;
    save.disabled = true;
    status.textContent = settings ? 'Зберігаємо ліміти…' : 'Завантажуємо ліміти…';
    try {
      const { data, error } = settings
        ? await db.rpc('sbuild_set_plan_analysis_caps', settings)
        : await db.rpc('sbuild_get_plan_analysis_caps', {}, { get: true });
      if (!current()) return;
      const row = data?.[0];
      const fields = ['deployment_cap', 'actor_cap', 'deployment_reserved', 'actor_reserved'];
      if (error || !row || fields.some(key => !Number.isSafeInteger(Number(row[key])) || Number(row[key]) < 0)) {
        throw error || new Error();
      }
      form.elements.deployment.value = String(row.deployment_cap);
      form.elements.personal.value = String(row.actor_cap);
      counts.textContent = 'Зарезервовані виклики за 24 години: ' +
        row.deployment_reserved + ' загалом, ' + row.actor_reserved + ' для вашого облікового запису.';
      if (row.deployment_cap === 0 || row.actor_cap === 0) counts.textContent += ' Нові виклики призупинено.';
      form.hidden = false;
      status.textContent = settings ? 'Ліміти збережено.' : '';
    } catch {
      if (current()) status.textContent = 'Не вдалося підтвердити ліміти аналізу.';
    } finally {
      if (ticket === revision) {
        busy = false;
        save.disabled = false;
      }
    }
  }
  panel.ontoggle = () => {
    if (panel.open) void update();
    else {
      revision++;
      busy = false;
      form.hidden = true;
      counts.textContent = '';
    }
  };
  form.onsubmit = event => {
    event.preventDefault();
    if (!form.checkValidity()) return;
    void update({ p_deployment_cap: form.elements.deployment.valueAsNumber, p_actor_cap: form.elements.personal.valueAsNumber });
  };
  return { sync };
}
