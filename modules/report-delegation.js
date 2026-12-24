import { getAppLanguage, mountAppLanguage } from './app-language.js';

export function mountReportDelegation(db, panel, getState, refreshReports) {
  const i18n = getAppLanguage(panel.ownerDocument) ?? mountAppLanguage({ document:panel.ownerDocument });
  const project = panel.querySelector('[data-delegation-project]');
  const form = panel.querySelector('[data-delegation-grant]');
  const routeForm = panel.querySelector('[data-approval-route]');
  const list = panel.querySelector('[data-delegation-current]');
  const reports = panel.querySelector('[data-delegation-reports]');
  const status = panel.querySelector('[role=status]');
  const bulkResults = document.createElement('ul');
  i18n.setLabel(bulkResults, 'approvalBulk.results');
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
    i18n.setPlainText(status, '');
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
      // Grant returns the requested UUID, while revoke, route and final approval return boolean.
      const expected = rpc === 'sbuild_grant_final_approval_delegation' ? fields.p_delegation_id : true;
      if (error || data !== expected) throw new Error('Operation refused');
      after?.();
      await load();
      if (rpc === 'sbuild_finalize_work_report') await refreshReports();
    } catch {
      if (request === revision) i18n.setText(status, 'delegationUi.changeUnconfirmed');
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
    const name = document.createElement('span');
    if (person?.full_name) name.textContent = person.full_name;
    else i18n.setText(name, 'delegationUi.unknownDelegate');
    row.append(name, ' · ' + format(grant.starts_at) + ' — ' + format(grant.ends_at));
    if (!grant.revoked_at && new Date(grant.ends_at) > new Date()) {
      const button = document.createElement('button');
      button.type = 'button';
      i18n.setText(button, 'delegationUi.revoke');
      button.onclick = () => {
        const reason = prompt(i18n.translate('delegationUi.revokeReason'))?.trim();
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
      approved: 'approvalBulk.approved',
      blocked: 'approvalBulk.blocked',
      not_eligible: 'approvalBulk.ineligible',
    };
    for (const report of selection) {
      const outcome = outcomes.get(report.id);
      const item = document.createElement('li');
      i18n.setText(item, 'approvalBulk.row', translate => ({
        description: report.description,
        outcome: translate(Object.hasOwn(messages, outcome) ? messages[outcome] : 'approvalBulk.unconfirmed'),
      }));
      bulkResults.append(item);
    }
    bulkResults.hidden = false;
    const approved = selection.filter(report => outcomes.get(report.id) === 'approved').length;
    const totals = { approved, total: selection.length };
    i18n.setText(status, 'approvalBulk.total', totals);
    return totals;
  }

  async function approveSelection(scope, selection) {
    const current = () => scope.revision === revision && scope.project === project.value &&
      scope.actor === getState().user?.id && !panel.hidden;
    if (busy || !current() || !selection.length || selection.length > selectionLimit) return;
    const name = project.selectedOptions[0]?.textContent || '';
    if (!confirm(i18n.translate('approvalBulk.confirm', { count: selection.length, project: name }))) return;
    busy = true;
    project.disabled = true;
    clearBulkResults();
    updateReportControls?.();
    i18n.setText(status, 'approvalBulk.pending');
    try {
      const { data, error } = await db.rpc('sbuild_finalize_work_reports', {
        p_project_id: scope.project,
        p_report_ids: selection.map(report => report.id),
      });
      if (!current()) return;
      if (error) throw new Error('Bulk approval failed');
      const totals = renderBulkResults(selection, data);
      const candidatesRefreshed = await load({ preserveBulkResults: true });
      if (!current()) return;
      let reportsRefreshed = false;
      try {
        reportsRefreshed = (await refreshReports()) !== false;
      } catch {
        // A failed read cannot invalidate the confirmed write.
      }
      if (current() && (!candidatesRefreshed || !reportsRefreshed)) {
        i18n.setText(status, 'approvalBulk.totalRefreshFailed', totals);
      }
    } catch {
      if (current()) i18n.setText(status, 'approvalBulk.failed');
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
    i18n.setText(approve, 'approvalBulk.submit');
    const instructions = document.createElement('p');
    const update = () => {
      for (const { checkbox, button, id } of controls) {
        checkbox.disabled = busy || (selected.size >= selectionLimit && !selected.has(id));
        button.disabled = busy;
      }
      approve.disabled = busy || selected.size === 0;
      i18n.setText(instructions, 'approvalBulk.count', { count: selected.size, limit: selectionLimit });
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
      const labelText = document.createElement('span');
      i18n.setText(labelText, 'approvalBulk.select', { description: report.description });
      label.append(checkbox, ' ', labelText);
      const button = document.createElement('button');
      button.type = 'button';
      i18n.setText(button, 'approvalBulk.finalizeOne', { description: report.description });
      button.onclick = () => {
        if (!busy && confirm(i18n.translate('approvalBulk.confirmOne'))) change('sbuild_finalize_work_report', { p_report_id: report.id });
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
    if (!preserveBulkResults) i18n.setText(status, 'delegationUi.loading');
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
        const placeholder = new Option('', '');
        i18n.setText(placeholder, 'delegationUi.chooseParticipant');
        form.elements.delegate.replaceChildren(placeholder, ...roster.data.map(item => {
          const option = new Option(item.full_name || '', item.user_id);
          if (!item.full_name) i18n.setText(option, 'delegationUi.unknownWorker');
          return option;
        }));
        form.hidden = false;
        list.replaceChildren(...grants.data.map(grant => grantRow(grant, roster.data)));
      }
      const options = await Promise.all(rows.data.map(async report => {
        const eligibility = await db.rpc('sbuild_can_finalize_work_report', { p_report_id: report.id });
        return eligibility.data === true ? report : null;
      }));
      if (request !== revision) return;
      updateReportControls = renderReports(options.filter(Boolean), { revision: request, project: pid, actor: user.id });
      if (!preserveBulkResults) {
        if (reports.childElementCount) i18n.setPlainText(status, '');
        else i18n.setText(status, 'approvalBulk.none');
      }
      return true;
    } catch {
      if (request === revision) {
        form.hidden = true;
        routeForm.hidden = true;
        if (!preserveBulkResults) i18n.setText(status, 'delegationUi.unavailable');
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
      i18n.setText(status, 'delegationUi.invalidPeriod');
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
