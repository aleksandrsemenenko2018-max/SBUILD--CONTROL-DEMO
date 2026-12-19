import { localizedUi } from './app-language.js';

export function mountProjectMembershipRevocation(sb, panel, getScope) {
  const form = panel.querySelector('form');
  const status = panel.querySelector('[role=status]');
  const ui = localizedUi(panel.ownerDocument, 'membershipRoster');
  const project = form.elements.project;
  const member = form.elements.member;
  const reason = form.elements.reason;
  const submit = form.querySelector('button[type=submit]');
  let sequence = 0;
  let busy = false;
  let retry;
  let loadedActor;

  async function load(preferred, revokedMember) {
    const scope = getScope();
    const current = ++sequence;
    const guard = () => current === sequence && panel.open && getScope()?.actor === scope.actor;
    if (loadedActor !== scope?.actor) {
      form.reset();
      panel.open = false;
      project.replaceChildren();
      retry = undefined;
      loadedActor = scope?.actor;
    }
    panel.hidden = !scope?.projects.length;
    member.replaceChildren(new Option('Оберіть учасника', ''));
    submit.disabled = true;
    ui.clear(status);
    if (!scope?.projects.length || !panel.open) return;
    project.replaceChildren(new Option('Оберіть об’єкт', ''),
      ...scope.projects.map(entry => new Option(entry.name, entry.id)));
    project.value = scope.projects.some(entry => entry.id === preferred) ? preferred : '';
    if (!project.value) return;
    const id = project.value;
    ui.text(status, 'loading');
    try {
      const result = await sb.rpc('sbuild_project_revocation_candidates', { p_project_id: id });
      if (!guard()) return;
      if (result.error || !Array.isArray(result.data)) throw result.error || new Error();
      for (const row of result.data) member.add(new Option(row.full_name, row.member_id));
      submit.disabled = !result.data.length;
      ui.plain(status, revokedMember
        ? (result.data.some(row => row.member_id === revokedMember)
          ? 'Операцію підтверджено, але учасник ще є у списку цього об’єкта. Оновіть список.'
          : 'Доступ до об’єкта відкликано.')
        : (result.data.length ? '' : 'Учасників для відкликання немає.'));
    } catch {
      if (guard()) ui.plain(status, 'Не вдалося завантажити учасників.');
    }
  }

  panel.ontoggle = () => {
    if (panel.open) void load(project.value);
    else sequence++;
  };
  project.onchange = () => {
    reason.value = '';
    void load(project.value);
  };
  form.onsubmit = async event => {
    event.preventDefault();
    const scope = getScope();
    const params = { p_project_id: project.value, p_member_id: member.value, p_reason: reason.value.trim() };
    if (busy || !panel.open || !scope?.projects.some(entry => entry.id === params.p_project_id) ||
      !params.p_member_id || !params.p_reason) return;
    const key = JSON.stringify(params);
    if (retry?.key !== key) {
      const confirmed = window.confirm('Відкликати доступ учасника до вибраного об’єкта?');
      if (!confirmed) return;
      retry = { key, id: crypto.randomUUID() };
    }
    busy = true;
    submit.disabled = true;
    const current = sequence;
    const selectedMember = member.value;
    const valid = () => current === sequence && panel.open && getScope()?.actor === scope.actor;
    try {
      const { data, error } = await sb.rpc('sbuild_revoke_project_membership', { ...params, p_operation_id: retry.id });
      if (!valid()) return;
      if (error || data !== retry.id) throw error || new Error();
      reason.value = '';
      retry = undefined;
      await load(params.p_project_id, selectedMember);
    } catch {
      if (valid()) ui.plain(status, 'Не вдалося підтвердити відкликання. Повторіть спробу.');
    } finally {
      busy = false;
      if (valid() && member.value === selectedMember) submit.disabled = false;
    }
  };

  return { sync: () => load(project.value) };
}
