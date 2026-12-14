export function mountStaffGlobalAccess(db, panel, getScope) {
  const form = panel.querySelector('form');
  const status = panel.querySelector('[role=status]');
  const project = form.elements.project;
  const member = form.elements.member;
  const reason = form.elements.reason;
  const submit = form.querySelector('button');
  let roles = new Map();
  let revision = 0;
  let actor;
  let retry;

  function action() {
    const account = roles.get(member.value);
    submit.disabled = !account;
    submit.textContent = account?.active === false ? 'Відновити доступ' : 'Вимкнути доступ';
  }

  async function load(projectId, memberId, message = '') {
    const scope = getScope();
    const version = ++revision;
    if (actor !== scope?.actor) {
      actor = scope?.actor;
      retry = undefined;
      panel.open = false;
      form.reset();
      project.replaceChildren();
    }
    panel.hidden = !scope?.projects.length;
    roles = new Map();
    member.replaceChildren(new Option('Оберіть працівника', ''));
    action();
    status.textContent = '';
    if (!scope?.projects.length || !panel.open) return;
    project.replaceChildren(new Option('Оберіть об’єкт', ''),
      ...scope.projects.map(item => new Option(item.name, item.id)));
    project.value = scope.projects.some(item => item.id === projectId) ? projectId : '';
    if (!project.value) return;
    const current = () => revision === version && panel.open && getScope()?.actor === scope.actor;
    status.textContent = 'Завантажуємо працівників…';
    try {
      const { data, error } = await db.rpc('sbuild_staff_access_roster', { p_project_id: projectId }, { get: true });
      if (!current()) return;
      if (error || !Array.isArray(data)) throw new Error();
      roles = new Map(data.map(account => [account.member_id, account]));
      for (const account of roles.values()) {
        member.add(new Option(account.full_name + (account.active ? '' : ' · доступ вимкнено'), account.member_id));
      }
      if (roles.has(memberId)) member.value = memberId;
      status.textContent = message || (roles.size ? '' : 'Немає працівників із доступом до керування.');
      action();
    } catch {
      if (current()) status.textContent = 'Не вдалося завантажити працівників.';
    }
  }

  panel.ontoggle = () => { if (panel.open) void load(project.value, member.value); else revision++; };
  project.onchange = () => { reason.value = ''; void load(project.value); };
  member.onchange = action;
  form.onsubmit = async event => {
    event.preventDefault();
    const scope = getScope();
    const account = roles.get(member.value);
    if (submit.disabled || !panel.open || !scope || !account || !reason.value.trim()) return;
    const payload = { p_member_id: account.member_id, p_active: !account.active, p_reason: reason.value.trim() };
    const key = JSON.stringify(payload);
    if (retry?.key !== key) {
      if (!window.confirm(payload.p_active ? 'Відновити доступ працівника на всіх його об’єктах?'
        : 'Вимкнути доступ працівника на всіх його об’єктах?')) return;
      retry = { key, id: crypto.randomUUID() };
    }
    const chosenProject = project.value;
    const version = revision;
    const current = () => revision === version && panel.open && getScope()?.actor === scope.actor;
    submit.disabled = true;
    try {
      const { data, error } = await db.rpc('sbuild_set_staff_active', { ...payload, p_operation_id: retry.id });
      if (!current()) return;
      if (error || data !== retry.id) throw new Error();
      reason.value = '';
      retry = undefined;
      await load(chosenProject, payload.p_member_id, payload.p_active ? 'Доступ відновлено.' : 'Доступ вимкнено.');
    } catch {
      if (current()) {
        status.textContent = 'Не вдалося підтвердити зміну. Повторіть спробу.';
        action();
      }
    }
  };
  return { sync: () => load(project.value, member.value) };
}
