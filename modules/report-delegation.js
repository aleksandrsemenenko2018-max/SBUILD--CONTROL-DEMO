export function mountReportDelegation(db, panel, getState, refreshReports) {
  const project = panel.querySelector('[data-delegation-project]');
  const form = panel.querySelector('[data-delegation-grant]');
  const routeForm = panel.querySelector('[data-approval-route]');
  const list = panel.querySelector('[data-delegation-current]');
  const reports = panel.querySelector('[data-delegation-reports]');
  const status = panel.querySelector('[role=status]');
  let revision = 0;
  let busy = false;
  let pending = null;

  function reset() {
    revision++;
    busy = false;
    pending = null;
    panel.hidden = true;
    panel.open = false;
    form.hidden = true;
    form.reset();
    routeForm.hidden = true;
    routeForm.reset();
    project.disabled = false;
    project.replaceChildren();
    list.replaceChildren();
    reports.replaceChildren();
    status.textContent = '';
  }

  function sync() {
    const { user, profile, projects } = getState();
    panel.hidden = !user || !profile?.active || !['owner', 'foreman', 'technical_director'].includes(profile.role);
    if (panel.hidden) return;
    const previous = project.value;
    project.replaceChildren(...projects.map(item => new Option(item.name, item.id)));
    if (projects.some(item => item.id === previous)) project.value = previous;
  }

  async function change(rpc, fields, after) {
    if (busy) return;
    const request = revision;
    busy = true;
    project.disabled = true;
    try {
      const { data, error } = await db.rpc(rpc, fields);
      if (request !== revision) return;
      if (error || data === false) throw new Error('Operation refused');
      after?.();
      await load();
      if (rpc === 'sbuild_finalize_work_report') await refreshReports();
    } catch {
      if (request === revision) status.textContent = 'Не вдалося підтвердити дію. Перевірте повноваження, строк або стан звіту.';
    } finally {
      if (request === revision) {
        busy = false;
        project.disabled = false;
      }
    }
  }

  function grantRow(grant, roster) {
    const row = document.createElement('li');
    const person = roster.find(item => item.user_id === grant.delegate_id);
    const format = value => new Date(value).toLocaleString('uk-UA');
    row.textContent = (person?.full_name || 'Уповноважена особа') + ' · ' +
      format(grant.starts_at) + ' — ' + format(grant.ends_at);
    if (!grant.revoked_at && new Date(grant.ends_at) > new Date()) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'Відкликати';
      button.onclick = () => {
        const reason = prompt('Підстава відкликання')?.trim();
        if (reason) change('sbuild_revoke_final_approval_delegation', { p_delegation_id: grant.id, p_reason: reason });
      };
      row.append(' ', button);
    }
    return row;
  }

  async function load() {
    const { user, profile } = getState();
    if (!panel.open || panel.hidden || !project.value || !user) return;
    const request = busy ? revision : ++revision;
    const pid = project.value;
    const owner = profile.role === 'owner';
    status.textContent = 'Перевіряємо повноваження…';
    routeForm.hidden = true;
    list.replaceChildren();
    reports.replaceChildren();
    try {
      const candidates = async () => {
        const fetchRows = () => db.from('sbuild_work_reports').select('id,description').eq('project_id', pid);
        const result = await fetchRows()
          .or('and(status.eq.submitted,approval_route.eq.direct),and(status.eq.foreman_approved,approval_route.eq.two_stage)')
          .limit(50);
        return result.error?.code === '42703' ? fetchRows().eq('status', 'foreman_approved').limit(50) : result;
      };
      const [rows, roster, grants, route] = await Promise.all([
        candidates(),
        owner ? db.rpc('sbuild_work_assignment_roster', { p_project_id: pid }) : { data: [] },
        owner ? db.from('sbuild_final_approval_delegations')
          .select('id,delegate_id,starts_at,ends_at,revoked_at').eq('project_id', pid)
          .order('starts_at', { ascending: false }).limit(100) : { data: [] },
        owner ? db.rpc('sbuild_get_work_approval_route', { p_project_id: pid }) : { data: null },
      ]);
      if (request !== revision) return;
      if (rows.error || roster.error || grants.error) throw new Error('Load failed');
      if (owner) {
        if (!route.error && ['direct', 'two_stage'].includes(route.data)) {
          routeForm.elements.route.value = route.data;
          routeForm.hidden = false;
        }
        form.elements.delegate.replaceChildren(new Option('Оберіть учасника', ''),
          ...roster.data.map(item => new Option(item.full_name || 'Працівник', item.user_id)));
        form.hidden = false;
        list.replaceChildren(...grants.data.map(grant => grantRow(grant, roster.data)));
      }
      const options = await Promise.all(rows.data.map(async report => {
        const eligibility = await db.rpc('sbuild_can_finalize_work_report', { p_report_id: report.id });
        return eligibility.data === true ? report : null;
      }));
      if (request !== revision) return;
      for (const report of options.filter(Boolean)) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = 'Остаточно погодити: ' + report.description;
        button.onclick = () => {
          if (confirm('Остаточно погодити звіт?')) change('sbuild_finalize_work_report', { p_report_id: report.id });
        };
        reports.append(button);
      }
      status.textContent = reports.childElementCount ? '' : 'Немає доступних звітів для остаточного погодження.';
    } catch {
      if (request === revision) {
        form.hidden = true;
        routeForm.hidden = true;
        status.textContent = 'Делегування недоступне. Перевірте стан сервера.';
      }
    }
  }

  form.onsubmit = event => {
    event.preventDefault();
    if (busy) return;
    try {
      const fields = {
        p_project_id: project.value,
        p_delegate_id: form.elements.delegate.value,
        p_starts_at: new Date(form.elements.starts.value).toISOString(),
        p_ends_at: new Date(form.elements.ends.value).toISOString(),
        p_reason: form.elements.reason.value.trim(),
      };
      if (!fields.p_reason || fields.p_starts_at >= fields.p_ends_at) throw new Error('Invalid grant');
      const identity = JSON.stringify(fields);
      if (pending?.identity !== identity) pending = { identity, id: crypto.randomUUID() };
      change('sbuild_grant_final_approval_delegation', { ...fields, p_delegation_id: pending.id }, () => {
        pending = null;
        form.reset();
      });
    } catch {
      status.textContent = 'Вкажіть підставу й правильний період.';
    }
  };
  routeForm.onsubmit = event => {
    event.preventDefault();
    const reason = routeForm.elements.routeReason.value.trim();
    if (busy || routeForm.hidden || !project.value || !reason) return;
    change('sbuild_set_work_approval_route', {
      p_project_id: project.value,
      p_route: routeForm.elements.route.value,
      p_reason: reason,
    }, () => { routeForm.elements.routeReason.value = ''; });
  };
  project.onchange = load;
  panel.ontoggle = () => { if (panel.open) { sync(); load(); } };
  return { sync, reset };
}
