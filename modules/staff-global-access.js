import { localizedUi } from './app-language.js';

export function mountStaffGlobalAccess(db, panel, getScope) {
  const form = panel.querySelector('form');
  const status = panel.querySelector('[role=status]');
  const ui = localizedUi(panel.ownerDocument, 'roleControls');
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
    ui.text(submit, account?.active === false ? 'restoreAccess' : 'disableAccess');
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
    member.replaceChildren(ui.option('chooseWorker'));
    action();
    ui.clear(status);
    if (!scope?.projects.length || !panel.open) return;
    project.replaceChildren(ui.option('chooseProject'),
      ...scope.projects.map(item => new Option(item.name, item.id)));
    project.value = scope.projects.some(item => item.id === projectId) ? projectId : '';
    if (!project.value) return;
    const current = () => revision === version && panel.open && getScope()?.actor === scope.actor;
    ui.text(status, 'loadingWorkers');
    try {
      const { data, error } = await db.rpc('sbuild_staff_access_roster', { p_project_id: projectId }, { get: true });
      if (!current()) return;
      if (error || !Array.isArray(data)) throw new Error();
      roles = new Map(data.map(account => [account.member_id, account]));
      for (const account of roles.values()) {
        const option = new Option(account.full_name, account.member_id);
        if (!account.active) ui.text(option, 'disabledWorker', { name: account.full_name });
        member.add(option);
      }
      if (roles.has(memberId)) member.value = memberId;
      if (message || !roles.size) ui.text(status, message || 'noManagedWorkers');
      else ui.clear(status);
      action();
    } catch {
      if (current()) ui.text(status, 'workersUnavailable');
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
      if (!window.confirm(ui.translate(payload.p_active ? 'confirmRestore' : 'confirmDisable'))) return;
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
      await load(chosenProject, payload.p_member_id, payload.p_active ? 'accessRestored' : 'accessDisabled');
    } catch {
      if (current()) {
        ui.text(status, 'changeUnconfirmed');
        action();
      }
    }
  };
  return { sync: () => load(project.value, member.value) };
}
