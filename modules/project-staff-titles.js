import { localizedUi } from './app-language.js';

export function mountProjectStaffTitles(db, panel, getScope) {
  const project = panel.querySelector('[data-title-project]');
  const status = panel.querySelector('[role=status]');
  const ui = localizedUi(panel.ownerDocument, 'roleControls');
  const results = panel.querySelector('ul');
  const form = panel.querySelector('form');
  const member = form.elements.member;
  const title = form.elements.title;
  const reason = form.elements.reason;
  const save = form.querySelector('button');
  let revision = 0;
  let actor;
  let rows = new Map();
  let retry;

  function selectMember() {
    const chosen = rows.get(member.value);
    title.value = chosen?.display_title ?? '';
    reason.value = '';
    save.disabled = !chosen;
  }

  async function load(selectedProject, selectedMember, message = '') {
    const scope = getScope();
    const ticket = ++revision;
    if (scope?.actor !== actor) {
      actor = scope?.actor;
      form.reset();
      panel.open = false;
      project.replaceChildren();
      retry = undefined;
    }
    panel.hidden = !scope?.projects.length;
    form.hidden = true;
    rows = new Map();
    results.replaceChildren();
    ui.clear(status);
    if (!scope?.projects.length || !panel.open) return;
    project.replaceChildren(ui.option('chooseProject'),
      ...scope.projects.map(entry => new Option(entry.name, entry.id)));
    project.value = scope.projects.some(entry => entry.id === selectedProject) ? selectedProject : '';
    if (!project.value) return;
    const id = project.value;
    const current = () => revision === ticket && panel.open && getScope()?.actor === scope.actor;
    ui.text(status, 'loadingTitles');
    try {
      const { data, error } = await db.rpc('sbuild_project_staff_titles', { p_project_id: id }, { get: true });
      if (!current()) return;
      if (error || !Array.isArray(data)) throw error || new Error();
      rows = new Map(data.map(row => [row.member_id, row]));
      for (const row of rows.values()) {
        const item = results.ownerDocument.createElement('li');
        item.textContent = row.display_title ? row.full_name + ' · ' + row.display_title : row.full_name;
        results.append(item);
      }
      if (message || !rows.size) ui.text(status, message || 'noTitles');
      else ui.clear(status);
      if (!scope.owner) return;
      form.hidden = false;
      member.replaceChildren(ui.option('chooseWorker'),
        ...Array.from(rows.values(), row => new Option(row.full_name, row.member_id)));
      if (rows.has(selectedMember)) member.value = selectedMember;
      selectMember();
    } catch {
      if (current()) ui.text(status, 'titlesUnavailable');
    }
  }

  panel.ontoggle = () => { if (panel.open) void load(project.value, member.value); else revision++; };
  project.onchange = () => void load(project.value);
  member.onchange = selectMember;
  form.onsubmit = async event => {
    event.preventDefault();
    const scope = getScope();
    if (!scope?.owner || !panel.open || save.disabled || !rows.has(member.value) || !reason.value.trim()) return;
    const values = { p_project_id: project.value, p_member_id: member.value, p_title: title.value.trim() || null,
      p_reason: reason.value.trim() };
    const key = JSON.stringify(values);
    if (retry?.key !== key) retry = { id: crypto.randomUUID(), key };
    const id = retry.id;
    const ticket = revision;
    const current = () => revision === ticket && panel.open && getScope()?.actor === scope.actor;
    save.disabled = true;
    try {
      const { data, error } = await db.rpc('sbuild_set_project_staff_title', { ...values, p_operation_id: id });
      if (!current()) return;
      if (error || data !== id) throw error || new Error();
      retry = undefined;
      await load(values.p_project_id, values.p_member_id, 'titleUpdated');
    } catch {
      if (current()) {
        save.disabled = false;
        ui.text(status, 'changeUnconfirmed');
      }
    }
  };
  return { sync: () => load(project.value, member.value) };
}
