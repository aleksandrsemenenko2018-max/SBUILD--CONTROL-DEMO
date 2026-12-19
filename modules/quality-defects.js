import { localizedUi } from './app-language.js';
import { mountDefectGuidance } from './defect-guidance.js';

const states = new Set(['opened','assigned','remediated','returned','accepted']);

export function mountQualityDefects(supabase, panel) {
  const ui = localizedUi(panel.ownerDocument, 'qualityDefects');
  const option = (key, value = '') => {
    const node = new Option('', value);
    ui.text(node, key);
    return node;
  };
  const labelState = (t, state) => states.has(state) ? t('qualityDefects.' + state) : state;
  const resetGuidance=mountDefectGuidance(panel.querySelector('[data-defect-guidance]'));
  const form = panel.querySelector('[data-open-defect]');
  const status = panel.querySelector('[role=status]');
  const list = panel.querySelector('[data-defect-list]');
  let scope = {};
  let requestId = 0;
  let busy = false;
  let pending = null;
  const missingReport = "__unavailable_report__";
  let lastLinkedReport = "";
  const submit = form.querySelector("button");
  const syncSubmit = () => { submit.disabled = form.elements.report.value === missingReport; };

  async function reload() {
    if (!scope.actor || !scope.project || busy) return;
    const current = ++requestId;
    const { project, role } = scope;
    const manager = ['owner', 'foreman'].includes(role);
    ui.text(status, 'loading');
    try {
      const [defects, zones, reports, roster] = await Promise.all([
        supabase.from('sbuild_quality_defects').select('id,title,description,status,revision,assigned_to,zone_id,report_id,resolution,review_note')
          .eq('project_id', project).order('created_at', { ascending: false }).limit(50),
        supabase.from('sbuild_zones').select('id,name').eq('project_id', project).order('name'),
        supabase.from('sbuild_work_reports').select('id,zone_id,description').eq('project_id', project).neq('status', 'owner_approved').limit(100),
        manager ? supabase.rpc('sbuild_work_assignment_roster', { p_project_id: project }) : { data: [] },
      ]);
      if (current !== requestId) return;
      if ([defects, zones, reports, roster].some(result => result.error)) throw new Error('Unable to load defects');
      const selectedZone = form.elements.zone.value;
      const selectedReport = form.elements.report.value === missingReport ? lastLinkedReport : form.elements.report.value;
      form.elements.zone.replaceChildren(option('zonePick'),
        ...zones.data.map(zone => new Option(zone.name, zone.id)));
      form.elements.zone.value = zones.data.some(zone => zone.id === selectedZone) ? selectedZone : '';
      const refreshReports = (preferred = '') => {
        const available = reports.data.filter(report => report.zone_id === form.elements.zone.value);
        form.elements.report.replaceChildren(option('noReport'),
          ...available.map(report => new Option(report.description, report.id)));
        if (preferred && !available.some(report => report.id === preferred)) {
          const unavailable = option('unavailableReport', missingReport);
          unavailable.disabled = true;
          form.elements.report.prepend(unavailable);
          form.elements.report.value = missingReport;
        } else {
          form.elements.report.value = preferred;
        }
        lastLinkedReport = preferred;
        syncSubmit();
      };
      form.elements.zone.onchange = () => refreshReports();
      form.elements.report.onchange = () => { lastLinkedReport = form.elements.report.value; syncSubmit(); };
      refreshReports(selectedReport);
      list.replaceChildren(...defects.data.map(defect => render(defect, manager, roster.data, zones.data, reports.data)));
      if (defects.data.length) ui.clear(status);
      else ui.text(status, 'empty');
    } catch {
      if (current === requestId) ui.text(status, 'loadFailed');
    }
  }

  async function mutate(operation, params, done) {
    if (busy || !scope.actor || !scope.project) return;
    const current = requestId;
    busy = true;
    ui.text(status, 'saving');
    try {
      const { error } = await supabase.rpc(operation, params);
      if (current !== requestId) return;
      if (error) throw error;
      done?.();
    } catch {
      if (current === requestId) ui.text(status, 'saveFailed');
      return;
    } finally {
      if (current === requestId) busy = false;
    }
    await reload();
  }

  function render(defect, manager, roster, zones, reports) {
    const item = document.createElement('article');
    item.className = 'item';
    const heading = document.createElement('strong');
    ui.text(heading, 'line', t => ({ message: defect.title + ' · ' + labelState(t, defect.status) }));
    item.append(heading);
    for (const text of [defect.description, defect.resolution, defect.review_note].filter(Boolean)) {
      const line = document.createElement('p');
      line.textContent = text;
      item.append(line);
    }
    const context = document.createElement('p');
    const zone = zones.find(entry => entry.id === defect.zone_id);
    const report = reports.find(entry => entry.id === defect.report_id);
    if (zone?.name || defect.report_id) {
      ui.text(context, 'line', t => ({ message: [
        zone?.name, defect.report_id && (report?.description ?? t('qualityDefects.linked')),
      ].filter(Boolean).join(' · ') }));
      item.append(context);
    }

    const history = document.createElement('details');
    const summary = document.createElement('summary');
    ui.text(summary, 'history');
    const events = document.createElement('ol');
    const feedback = document.createElement('p');
    feedback.setAttribute('role', 'status');
    history.append(summary, feedback, events);
    history.ontoggle = async () => {
      if (!history.open) return;
      const current = requestId;
      ui.text(feedback, 'historyLoading');
      events.replaceChildren();
      try {
        const { data, error } = await supabase.from('sbuild_quality_defect_events')
          .select('revision,created_at,new_status,note').eq('defect_id', defect.id)
          .order('revision', { ascending: false }).limit(100);
        if (current !== requestId || !history.open) return;
        if (error) throw error;
        for (const event of data) {
          const row = document.createElement('li');
          const date = new Date(event.created_at).toLocaleString('uk-UA', { timeZone: 'Europe/Kyiv' });
          ui.text(row, 'line', t => ({ message: [date, labelState(t, event.new_status), event.note].filter(Boolean).join(' · ') }));
          events.append(row);
        }
        if (data.length) ui.clear(feedback);
        else ui.text(feedback, 'historyEmpty');
      } catch {
        if (current === requestId && history.open) ui.text(feedback, 'historyFailed');
      }
    };
    item.append(history);
    const base = { p_defect_id: defect.id, p_expected_revision: defect.revision };
    function action(label, input, operation, values) {
      const actionForm = document.createElement('form');
      const field = document.createElement('label');
      const caption = document.createElement('span');
      ui.text(caption, label);
      field.append(caption, input);
      const submit = document.createElement('button');
      ui.text(submit, label);
      actionForm.append(field, submit);
      actionForm.onsubmit = event => {
        event.preventDefault();
        mutate(operation, { ...base, ...values(input.value) });
      };
      item.append(actionForm);
    }
    function note() {
      const field = document.createElement('input');
      field.required = true;
      field.maxLength = 2000;
      return field;
    }
    if (manager && ['opened', 'assigned', 'returned'].includes(defect.status)) {
      const assignee = document.createElement('select');
      assignee.required = true;
      assignee.add(option('assigneePick'));
      for (const person of roster) assignee.add(person.full_name ? new Option(person.full_name, person.user_id) : option('worker', person.user_id));
      action('assign', assignee, 'sbuild_assign_quality_defect', p_assigned_to => ({ p_assigned_to }));
    }
    if (defect.assigned_to === scope.actor && ['assigned', 'returned'].includes(defect.status)) {
      action('remediate', note(), 'sbuild_submit_quality_defect_remediation', p_resolution => ({ p_resolution }));
    }
    if (manager && defect.assigned_to !== scope.actor && defect.status === 'remediated') {
      for (const [label, p_accept] of [['accept', true], ['return', false]]) {
        action(label, note(), 'sbuild_review_quality_defect', p_review_note => ({ p_review_note, p_accept }));
      }
    }
    return item;
  }

  form.onsubmit = event => {
    event.preventDefault();
    if (busy || submit.disabled || !scope.actor || !scope.project) return;
    const fields = {
      p_project_id: scope.project, p_zone_id: form.elements.zone.value, p_report_id: form.elements.report.value || null,
      p_title: form.elements.title.value.trim(), p_description: form.elements.description.value.trim(),
    };
    const key = JSON.stringify(fields);
    if (pending?.key !== key) pending = { key, id: crypto.randomUUID() };
    mutate('sbuild_open_quality_defect', { ...fields, p_defect_id: pending.id }, () => {
      pending = null;
      lastLinkedReport = "";
      form.reset();
      resetGuidance();
    });
  };
  panel.querySelector('[data-defect-refresh]').onclick = reload;
  panel.ontoggle = () => { if (panel.open) reload(); };

  return {
    setScope(actor, project, role) {
      if (scope.actor === actor && scope.project === project && scope.role === role) return;
      scope = { actor, project, role };
      requestId++;
      pending = null;
      lastLinkedReport = "";
      busy = false;
      panel.open = false;
      panel.hidden = !actor || !project;
      form.reset();
      resetGuidance();
      form.elements.zone.onchange = null;
      form.elements.report.onchange = null;
      form.elements.zone.replaceChildren();
      form.elements.report.replaceChildren();
      form.querySelector('button').disabled = true;
      list.replaceChildren();
      ui.clear(status);
    },
  };
}
