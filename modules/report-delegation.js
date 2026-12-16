export function mountReportDelegation(db, panel, getState, refreshReports) {
  const project = panel.querySelector('[data-delegation-project]');
  const form = panel.querySelector('[data-delegation-grant]');
  const routeForm = panel.querySelector('[data-approval-route]');
  const list = panel.querySelector('[data-delegation-current]');
  const reports = panel.querySelector('[data-delegation-reports]');
  const status = panel.querySelector('[role=status]');
  const bulkResults = document.createElement('ul');
  bulkResults.setAttribute('aria-label', 'Результати групового погодження');
  bulkResults.hidden = true;
  reports.after(bulkResults);
  const selectionLimit = 25;
  let revision = 0;
  let busy = false;
  let pending = null;
  let updateReportControls = null;

  function reset() {
    revision++;
    busy = false;
    pending = null;
    updateReportControls = null;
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
    clearBulkResults();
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
    updateReportControls?.();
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
        updateReportControls?.();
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

  function clearBulkResults() {
    bulkResults.replaceChildren();
    bulkResults.hidden = true;
  }

  function renderBulkResults(selection, response) {
    const outcomes = new Map();
    const expectedIds = new Set(selection.map(report => report.id));
    for (const row of Array.isArray(response) ? response : []) {
      if (!row || !expectedIds.has(row.report_id)) continue;
      outcomes.set(row.report_id, outcomes.has(row.report_id) ? null : row.outcome);
    }
    const messages = {
      approved: 'Погоджено',
      blocked: 'Не пройдено обов’язкову перевірку',
      not_eligible: 'Погодження недоступне',
    };
    for (const report of selection) {
      const outcome = outcomes.get(report.id);
      const item = document.createElement('li');
      item.textContent = report.description + ' · ' +
        (Object.hasOwn(messages, outcome) ? messages[outcome] : 'Результат не підтверджено');
      bulkResults.append(item);
    }
    bulkResults.hidden = false;
    const approved = selection.filter(report => outcomes.get(report.id) === 'approved').length;
    status.textContent = 'Погоджено звітів: ' + approved + ' з ' + selection.length + '.';
  }

  async function approveSelection(scope, selection) {
    const current = () => scope.revision === revision && scope.project === project.value &&
      scope.actor === getState().user?.id && !panel.hidden;
    if (busy || !current() || !selection.length || selection.length > selectionLimit) return;
    const name = project.selectedOptions[0]?.textContent || '';
    if (!confirm('Остаточно погодити вибрані звіти (' + selection.length + ') на об’єкті «' + name + '»?')) return;
    busy = true;
    project.disabled = true;
    clearBulkResults();
    updateReportControls?.();
    status.textContent = 'Погоджуємо вибрані звіти…';
    try {
      const { data, error } = await db.rpc('sbuild_finalize_work_reports', {
        p_project_id: scope.project,
        p_report_ids: selection.map(report => report.id),
      });
      if (!current()) return;
      if (error) throw new Error('Bulk approval failed');
      renderBulkResults(selection, data);
      const candidatesRefreshed = await load({ preserveBulkResults: true });
      if (!current()) return;
      let reportsRefreshed = false;
      try {
        reportsRefreshed = (await refreshReports()) !== false;
      } catch {
        // A failed read cannot invalidate the confirmed write.
      }
      if (current() && (!candidatesRefreshed || !reportsRefreshed)) {
        status.textContent += ' Не вдалося оновити список звітів.';
      }
    } catch {
      if (current()) status.textContent = 'Не вдалося отримати результат групового погодження. Перевірте стан звітів перед повтором.';
    } finally {
      if (scope.revision === revision) {
        busy = false;
        project.disabled = false;
        updateReportControls?.();
      }
    }
  }

  function renderReports(options, scope) {
    if (!options.length) return;
    const selected = new Set();
    const controls = [];
    const approve = document.createElement('button');
    approve.type = 'button';
    approve.textContent = 'Погодити вибрані звіти';
    const instructions = document.createElement('p');
    const update = () => {
      for (const { checkbox, button, id } of controls) {
        checkbox.disabled = busy || (selected.size >= selectionLimit && !selected.has(id));
        button.disabled = busy;
      }
      approve.disabled = busy || selected.size === 0;
      instructions.textContent = 'Вибрано ' + selected.size + ' з ' + selectionLimit + ' звітів.';
    };
    for (const report of options) {
      const row = document.createElement('div');
      const label = document.createElement('label');
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.onchange = () => {
        if (checkbox.checked && selected.size < selectionLimit) selected.add(report.id);
        else {
          checkbox.checked = false;
          selected.delete(report.id);
        }
        update();
      };
      label.append(checkbox, ' Вибрати: ' + report.description);
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'Остаточно погодити: ' + report.description;
      button.onclick = () => {
        if (!busy && confirm('Остаточно погодити звіт?')) change('sbuild_finalize_work_report', { p_report_id: report.id });
      };
      row.append(label, ' ', button);
      reports.append(row);
      controls.push({ checkbox, button, id: report.id });
    }
    approve.onclick = () => approveSelection(scope, options.filter(report => selected.has(report.id)));
    reports.append(instructions, approve);
    update();
    return update;
  }

  async function load({ preserveBulkResults = false } = {}) {
    const { user, profile } = getState();
    if (!panel.open || panel.hidden || !project.value || !user) return;
    const request = busy ? revision : ++revision;
    const pid = project.value;
    const owner = profile.role === 'owner';
    if (!preserveBulkResults) status.textContent = 'Перевіряємо повноваження…';
    routeForm.hidden = true;
    list.replaceChildren();
    reports.replaceChildren();
    updateReportControls = null;
    if (!preserveBulkResults) clearBulkResults();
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
      updateReportControls = renderReports(options.filter(Boolean), { revision: request, project: pid, actor: user.id });
      if (!preserveBulkResults) status.textContent = reports.childElementCount ? '' : 'Немає доступних звітів для остаточного погодження.';
      return true;
    } catch {
      if (request === revision) {
        form.hidden = true;
        routeForm.hidden = true;
        if (!preserveBulkResults) status.textContent = 'Делегування недоступне. Перевірте стан сервера.';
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
  project.onchange = () => { if (!busy) load(); };
  panel.ontoggle = () => { if (panel.open && !busy) { sync(); load(); } };
  return { sync, reset };
}
