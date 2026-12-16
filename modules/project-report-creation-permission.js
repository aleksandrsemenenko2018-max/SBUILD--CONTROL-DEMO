export function mountReportCreationPermission(db, panel, getScope, behavior = {}) {
  const form = panel.querySelector('form');
  const status = panel.querySelector('[role=status]');
  const project = form.elements.project;
  const person = form.elements.person;
  const reason = form.elements.reason;
  const submit = form.querySelector('button[type=submit]');
  let candidates = new Map();
  let request = 0;
  let actor;
  let pending;

  function updateAction() {
    const row = candidates.get(person.value);
    submit.disabled = !row;
    submit.textContent = row?.blocked ? 'Зняти обмеження' : 'Обмежити подання';
  }

  async function reload(selectedProject, selectedEmployee, message = '') {
    const scope = getScope();
    const ticket = ++request;
    if (actor !== scope?.actor) {
      pending = undefined;
      actor = scope?.actor;
      panel.open = false;
      form.reset();
      project.replaceChildren();
    }
    panel.hidden = !scope?.projects.length;
    candidates = new Map();
    person.replaceChildren(new Option('Оберіть працівника', ''));
    updateAction();
    status.textContent = '';
    if (!scope?.projects.length || !panel.open) return;
    project.replaceChildren(new Option('Оберіть об’єкт', ''),
      ...scope.projects.map(item => new Option(item.name, item.id)));
    project.value = scope.projects.some(item => item.id === selectedProject) ? selectedProject : '';
    const current = () => request === ticket && panel.open && getScope()?.actor === scope.actor;
    if (!project.value) return;
    status.textContent = 'Завантажуємо працівників…';
    try {
      const { data, error } = await db.rpc(behavior.candidates ?? 'sbuild_work_report_creation_candidates', { p_project_id: project.value, ...behavior.args });
      if (!current()) return;
      if (error || !Array.isArray(data)) throw error || new Error();
      candidates = new Map(data.map(row => [row.member_id, row]));
      for (const row of candidates.values()) {
        person.add(new Option(row.full_name + (row.blocked ? ' · подання обмежено' : ''), row.member_id));
      }
      if (candidates.has(selectedEmployee)) person.value = selectedEmployee;
      status.textContent = message || (data.length ? '' : 'На цьому об’єкті немає працівників.');
      updateAction();
    } catch {
      if (current()) status.textContent = 'Не вдалося завантажити працівників.';
    }
  }

  panel.ontoggle = () => { if (panel.open) void reload(project.value, person.value); else request++; };
  project.onchange = () => { reason.value = ''; void reload(project.value); };
  person.onchange = updateAction;
  form.onsubmit = async event => {
    event.preventDefault();
    const scope = getScope();
    const employee = candidates.get(person.value);
    if (!panel.open || submit.disabled || !scope || !employee || !reason.value.trim()) return;
    const values = { p_project_id: project.value, p_member_id: employee.member_id,
      p_blocked: !employee.blocked, p_reason: reason.value.trim() };
    const key = JSON.stringify(values);
    if (pending?.key !== key) pending = { key, id: crypto.randomUUID() };
    const id = pending.id;
    const ticket = request;
    const current = () => request === ticket && panel.open && getScope()?.actor === scope.actor;
    submit.disabled = true;
    try {
      const { data, error } = await db.rpc(behavior.save ?? 'sbuild_set_work_report_creation_block', { ...values, p_operation_id: id, ...behavior.args });
      if (!current()) return;
      if (error || data !== id) throw error || new Error();
      pending = undefined;
      reason.value = '';
      await reload(values.p_project_id, values.p_member_id, 'Обмеження оновлено.');
    } catch {
      if (current()) {
        status.textContent = 'Не вдалося підтвердити зміну. Повторіть спробу.';
        updateAction();
      }
    }
  };
  return { sync: () => reload(project.value, person.value) };
}
