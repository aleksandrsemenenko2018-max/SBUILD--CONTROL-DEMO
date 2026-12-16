import { mountDefectGuidance } from './defect-guidance.js';

const states = {
  opened: 'Відкрито', assigned: 'Призначено', remediated: 'Очікує приймання',
  returned: 'На доопрацюванні', accepted: 'Прийнято',
};

export function mountQualityDefects(supabase, panel) {
  const resetGuidance=mountDefectGuidance(panel.querySelector('[data-defect-guidance]'));
  const form = panel.querySelector('[data-open-defect]');
  const status = panel.querySelector('[role=status]');
  const list = panel.querySelector('[data-defect-list]');
  let scope = {};
  let requestId = 0;
  let busy = false;
  let pending = null;

  async function reload() {
    if (!scope.actor || !scope.project || busy) return;
    const current = ++requestId;
    const { project, role } = scope;
    const manager = ['owner', 'foreman'].includes(role);
    status.textContent = 'Завантажуємо дефекти…';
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
      form.elements.zone.replaceChildren(new Option('Оберіть зону', ''),
        ...zones.data.map(zone => new Option(zone.name, zone.id)));
      form.elements.zone.value = zones.data.some(zone => zone.id === selectedZone) ? selectedZone : '';
      const refreshReports = () => {
        form.elements.report.replaceChildren(new Option('Без звіту', ''),
          ...reports.data.filter(report => report.zone_id === form.elements.zone.value)
            .map(report => new Option(report.description, report.id)));
      };
      form.elements.zone.onchange = refreshReports;
      refreshReports();
      form.querySelector('button').disabled = false;
      list.replaceChildren(...defects.data.map(defect => render(defect, manager, roster.data, zones.data, reports.data)));
      status.textContent = defects.data.length ? '' : 'Дефектів поки немає.';
    } catch {
      if (current === requestId) status.textContent = 'Не вдалося завантажити дефекти. Спробуйте ще раз.';
    }
  }

  async function mutate(operation, params, done) {
    if (busy || !scope.actor || !scope.project) return;
    const current = requestId;
    busy = true;
    status.textContent = 'Зберігаємо…';
    try {
      const { error } = await supabase.rpc(operation, params);
      if (current !== requestId) return;
      if (error) throw error;
      done?.();
    } catch {
      if (current === requestId) status.textContent = 'Не вдалося зберегти. Оновіть список або повторіть спробу.';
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
    heading.textContent = defect.title + ' · ' + (states[defect.status] ?? defect.status);
    item.append(heading);
    for (const text of [defect.description, defect.resolution, defect.review_note].filter(Boolean)) {
      const line = document.createElement('p');
      line.textContent = text;
      item.append(line);
    }
    const context = document.createElement('p');
    const zone = zones.find(entry => entry.id === defect.zone_id);
    const report = reports.find(entry => entry.id === defect.report_id);
    context.textContent = [
      zone?.name,
      defect.report_id && (report?.description ?? 'Прив’язано до робочого звіту'),
    ].filter(Boolean).join(' · ');
    if (context.textContent) item.append(context);

    const history = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = 'Історія порушення';
    const events = document.createElement('ol');
    const feedback = document.createElement('p');
    feedback.setAttribute('role', 'status');
    history.append(summary, feedback, events);
    history.ontoggle = async () => {
      if (!history.open) return;
      const current = requestId;
      feedback.textContent = 'Завантажуємо історію…';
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
          row.textContent = [date, states[event.new_status], event.note].filter(Boolean).join(' · ');
          events.append(row);
        }
        feedback.textContent = data.length ? '' : 'Записів історії немає.';
      } catch {
        if (current === requestId && history.open) feedback.textContent = 'Не вдалося завантажити історію. Відкрийте її повторно.';
      }
    };
    item.append(history);
    const base = { p_defect_id: defect.id, p_expected_revision: defect.revision };
    function action(label, input, operation, values) {
      const actionForm = document.createElement('form');
      const field = document.createElement('label');
      field.textContent = label;
      field.append(input);
      const submit = document.createElement('button');
      submit.textContent = label;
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
      assignee.add(new Option('Оберіть виконавця', ''));
      for (const person of roster) assignee.add(new Option(person.full_name || 'Працівник', person.user_id));
      action('Призначити виконавця', assignee, 'sbuild_assign_quality_defect', p_assigned_to => ({ p_assigned_to }));
    }
    if (defect.assigned_to === scope.actor && ['assigned', 'returned'].includes(defect.status)) {
      action('Подати виправлення', note(), 'sbuild_submit_quality_defect_remediation', p_resolution => ({ p_resolution }));
    }
    if (manager && defect.assigned_to !== scope.actor && defect.status === 'remediated') {
      for (const [label, p_accept] of [['Прийняти виправлення', true], ['Повернути на доопрацювання', false]]) {
        action(label, note(), 'sbuild_review_quality_defect', p_review_note => ({ p_review_note, p_accept }));
      }
    }
    return item;
  }

  form.onsubmit = event => {
    event.preventDefault();
    if (busy || !scope.actor || !scope.project) return;
    const fields = {
      p_project_id: scope.project, p_zone_id: form.elements.zone.value, p_report_id: form.elements.report.value || null,
      p_title: form.elements.title.value.trim(), p_description: form.elements.description.value.trim(),
    };
    const key = JSON.stringify(fields);
    if (pending?.key !== key) pending = { key, id: crypto.randomUUID() };
    mutate('sbuild_open_quality_defect', { ...fields, p_defect_id: pending.id }, () => {
      pending = null;
      form.reset();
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
      busy = false;
      panel.open = false;
      panel.hidden = !actor || !project;
      form.reset();
      resetGuidance();
      form.elements.zone.onchange = null;
      form.elements.zone.replaceChildren();
      form.elements.report.replaceChildren();
      form.querySelector('button').disabled = true;
      list.replaceChildren();
      status.textContent = '';
    },
  };
}
