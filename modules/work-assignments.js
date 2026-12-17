import { localizedUi } from './app-language.js';
import { getCatalogWork, searchWorkCatalog } from "./work-catalog.js";


const table = 'sbuild_work_assignments';
const reportTable = 'sbuild_work_reports';

function fill(select, rows, placeholder, ui) {
  const previous = select.value;
  const option = row => {
    const node = new Option(row.name ?? '', row.id);
    if (row.key) ui.text(node, row.key);
    return node;
  };
  select.replaceChildren(...(placeholder ? [option({ key: placeholder, id: '' })] : []), ...rows.map(option));
  if ([...select.options].some(option => option.value === previous)) select.value = previous;
}

function button(ui, label, onClick) {
  const control = document.createElement('button');
  control.type = 'button';
  ui.text(control, label);
  control.addEventListener('click', onClick);
  return control;
}

function zoneLabels(zones) {
  const byId = new Map(zones.map(zone => [zone.id, zone]));
  return zones.map(zone => {
    const path = [zone.name];
    const visited = new Set([zone.id]);
    let parent = byId.get(zone.parent_id);
    while (parent && !visited.has(parent.id)) {
      visited.add(parent.id);
      path.unshift(parent.name);
      parent = byId.get(parent.parent_id);
    }
    return { id: zone.id, name: path.join(' / ') };
  });
}

export function mountWorkAssignments({ sb, panel, getState, prepareReport }) {
  const ui = localizedUi(panel.ownerDocument, 'assignments');
  const project = panel.querySelector('#assignmentProject');
  const form = panel.querySelector('#assignmentForm');
  const catalog = form.querySelector('[data-assignment-catalog]');
  const memory = form.querySelector('[data-assignment-memory]');
  const insertMemory = form.querySelector('[data-assignment-memory-add]');
  catalog.append(...searchWorkCatalog().filter(work => work.inspectionSteps.length)
    .map(work => new Option(work.label, work.id)));
  const draftMemory = () => {
    const work = getCatalogWork(catalog.value);
    if (!work?.inspectionSteps.length) return '';
    return ['Пам’ятка · ' + work.label,
      ...work.inspectionSteps.map(step => step.order + '. ' + step.label)].join('\n');
  };
  function syncMemory() {
    memory.textContent = draftMemory();
    memory.hidden = !memory.textContent;
    insertMemory.hidden = memory.hidden;
  }
  catalog.addEventListener('change', syncMemory);
  form.addEventListener('reset', () => queueMicrotask(syncMemory));
  insertMemory.addEventListener('click', () => {
    const instruction = form.elements.instruction_text;
    const text = draftMemory();
    if (!text || instruction.value.includes(text)) return;
    const next = [instruction.value.trimEnd(), text].filter(Boolean).join('\n\n');
    if (next.length > instruction.maxLength) return;
    instruction.value = next;
    instruction.focus();
  });
  const priority = form.elements.priority;
  const list = panel.querySelector('#assignmentList');
  const feedback = panel.querySelector('#assignmentStatus');
  const predecessorField = document.createElement('label');
  const predecessorSelect = document.createElement('select');
  predecessorSelect.name = 'predecessor_assignment_id';
  predecessorField.append(caption('predecessor'), predecessorSelect);
  predecessorField.classList.add('hidden');
  form.querySelector('button[type="submit"]').before(predecessorField);
  function caption(key) {
    const node = document.createElement('span');
    ui.text(node, key);
    return node;
  }
  const stateLabel = (t, state) => t('assignments.' + state);
  let generation = 0;
  let viewRevision = 0;
  let loadedPredecessors = null;
  let priorityScope;

  function predecessorOptions(scope, zone, taskId) {
    return [...scope.tasks.values()].filter(candidate => {
      if (candidate.zone_id !== zone || candidate.status === 'cancelled' || candidate.id === taskId) return false;
      const visited = new Set();
      let current = candidate;
      while (current?.predecessor_assignment_id) {
        const id = current.predecessor_assignment_id;
        if (id === taskId || visited.has(id)) return false;
        visited.add(id);
        current = scope.tasks.get(id);
      }
      return true;
    }).map(task => ({ id: task.id, name: task.title }));
  }

  function updateCreationPredecessors() {
    const zone = form.elements.zone_id.value;
    const scope = loadedPredecessors;
    predecessorField.classList.toggle('hidden', !scope);
    predecessorSelect.disabled = !scope || !zone;
    fill(predecessorSelect, scope ? predecessorOptions(scope, zone) : [], 'none', ui);
  }

  function reset() {
    viewRevision += 1;
    generation += 1;
    priorityScope = undefined;
    panel.open = false;
    form.reset();
    form.classList.add('hidden');
    form.elements.zone_id.replaceChildren();
    form.elements.assigned_to.replaceChildren();
    project.replaceChildren();
    list.replaceChildren();
    loadedPredecessors = null;
    updateCreationPredecessors();
    ui.clear(feedback);
  }

  async function changeStatus(task, status, reportId, { activeView, activeRow }) {
    const id = project.value;
    const { data, error } = await sb.from(table)
      .update({ status, report_id: reportId })
      .eq('project_id', id)
      .eq('id', task.id)
      .eq('status', task.status)
      .select('id');
    if (!activeView()) return;
    if (error || !data?.length) {
      if (!activeRow()) return;
      if (error?.message === 'The predecessor must be finally approved before starting or submitting this work') ui.text(feedback, 'wait');
      else if (error?.message) ui.plain(feedback, error.message);
      else ui.text(feedback, 'changed');
      return;
    }
    await reload();
  }

  function action(row, label, run) {
    const control = button(ui, label, async () => {
      const request = generation;
      const view = viewRevision;
      const { user, profile } = getState();
      const projectId = project.value;
      // A confirmed action still belongs to this view after another row reloads it.
      // Feedback for an obsolete row must not replace the current list.
      const activeView = () => view === viewRevision && panel.open && projectId === project.value &&
        user?.id === getState().user?.id && profile?.role === getState().profile?.role;
      const activeRow = () => activeView() && request === generation && control.isConnected;
      if (!activeRow()) return;
      control.disabled = true;
      try {
        await run({ activeView, activeRow });
      } catch {
        if (activeRow()) ui.text(feedback, 'actionFailed');
      } finally {
        control.disabled = false;
      }
    });
    row.append(control);
    return control;
  }

  function showHistory(row, task) {
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    ui.text(summary, 'history');
    const history = document.createElement('ol');
    details.append(summary, history);
    row.append(details);
    details.addEventListener('toggle', async () => {
      if (!details.open) return;
      ui.text(history, 'loading');
      try {
        const { data, error } = await sb.from('sbuild_work_assignment_events')
          .select('id,old_status,new_status,changed_at')
          .eq('assignment_id', task.id)
          .order('id')
          .limit(100);
        if (error) {
          ui.plain(history, error.message);
          return;
        }
        const rows = (data || []).map(event => {
          const item = document.createElement('li');
          const date = new Date(event.changed_at).toLocaleString('uk-UA');
          ui.text(item, 'line', t => ({
            message: date + ' · ' + (event.old_status ? stateLabel(t, event.old_status) + ' → ' : '') + stateLabel(t, event.new_status),
          }));
          return item;
        });
        ui.clear(history);
        history.replaceChildren(...rows);
      } catch {
        ui.text(history, 'historyFailed');
      }
    });
  }

  function editPredecessor(row, task, scope) {
    const label = document.createElement('label');
    const select = document.createElement('select');
    label.append(caption('predecessor'), select);
    const options = predecessorOptions(scope, task.zone_id, task.id);
    if (task.predecessor_assignment_id && !options.some(option => option.id === task.predecessor_assignment_id)) {
      options.unshift({ id: task.predecessor_assignment_id, key: 'current' });
    }
    fill(select, options, 'none', ui);
    select.value = task.predecessor_assignment_id || '';
    row.append(label);
    const save = action(row, 'predecessorSave', async () => {
      const current = () => loadedPredecessors === scope && project.value === scope.project &&
        getState().user?.id === scope.actor;
      if (!current() || select.value === (task.predecessor_assignment_id || '')) return;
      const predecessor = select.value || null;
      if (predecessor && !predecessorOptions(scope, task.zone_id, task.id).some(option => option.id === predecessor)) return;
      select.disabled = true;
      try {
        const update = sb.from(table).update({ predecessor_assignment_id: predecessor })
          .eq('id', task.id).eq('project_id', scope.project).eq('status', 'assigned');
        const result = await (task.predecessor_assignment_id
          ? update.eq('predecessor_assignment_id', task.predecessor_assignment_id)
          : update.is('predecessor_assignment_id', null)).select('id');
        if (!current()) return;
        if (result.error || !result.data?.length) {
          if (result.error?.message) ui.plain(feedback, result.error.message);
          else ui.text(feedback, 'changed');
          return;
        }
        await reload();
      } catch {
        if (current()) ui.text(feedback, 'saveFailed');
      } finally {
        select.disabled = false;
      }
    });
    save.disabled = true;
    select.onchange = () => { save.disabled = select.value === (task.predecessor_assignment_id || ''); };
  }

  function renderTask(task, user, manager, roster, zones, reports, scope) {
    const row = document.createElement('article');
    row.className = 'item';
    const title = document.createElement('strong');
    title.textContent = task.title;
    const description = document.createElement('p');
    const status = task.report?.status || task.status;
    const zone = zones.get(task.zone_id);
    const worker = roster.get(task.assigned_to);
    ui.text(description, 'line', t => ({message: [task.priority === 'urgent' ? t('assignments.urgent') : '',
      zone || t('assignments.noZone'), stateLabel(t, status), worker, task.due_on].filter(Boolean).join(' · ')}));
    row.append(title, description);
    const predecessor = task.predecessor_assignment_id && scope?.tasks.get(task.predecessor_assignment_id);
    const waiting = Boolean(predecessor && predecessor.report?.status !== 'owner_approved');
    if (task.predecessor_assignment_id) {
      const hint = document.createElement('p');
      if (predecessor) {
        ui.text(hint, 'predecessorHint', t => ({ name: predecessor.title,
          message: t(waiting ? 'assignments.waiting' : 'assignments.done') }));
      } else {
        ui.text(hint, 'predecessorUnknown');
      }
      row.append(hint);
    }
    if (manager && scope && task.status === 'assigned') editPredecessor(row, task, scope);
    if (task.instruction_text) {
      const details = document.createElement('details');
      const summary = document.createElement('summary');
      ui.text(summary, 'instructionTitle');
      const instruction = document.createElement('p');
      instruction.style.whiteSpace = 'pre-wrap';
      instruction.textContent = task.instruction_text;
      details.append(summary, instruction);
      if (task.acknowledgement) {
        const signed = document.createElement('p');
        ui.text(signed, 'acknowledged', {
          date: new Date(task.acknowledgement.acknowledged_at).toLocaleString('uk-UA'),
        });
        details.append(signed);
      } else if (task.assigned_to === user.id && task.status === 'assigned') {
        action(details, 'acknowledge', async ({ activeView, activeRow }) => {
          const { error } = await sb.from('sbuild_work_assignment_acknowledgements')
            .insert({ assignment_id: task.id });
          if (!activeView()) return;
          if (error && error.code !== '23505') {
            if (activeRow()) ui.plain(feedback, error.message);
            return;
          }
          await reload();
        });
      }
      row.append(details);
    }

    if (task.assigned_to === user.id) {
      const readyToStart = task.status === 'assigned' && (!task.instruction_text || task.acknowledgement);
      if (readyToStart || status === 'returned') {
        const start = action(row, status === 'returned' ? 'resume' : 'start',
          current => changeStatus(task, 'in_progress', null, current));
        start.disabled = waiting;
      }
      if (task.status === 'in_progress') {
        action(row, 'reportCreate', () => prepareReport(task));
        const candidates = reports.filter(report => report.zone_id === task.zone_id);
        if (candidates.length) {
          const label = document.createElement('label');
          label.append(caption('report'));
          const select = document.createElement('select');
          fill(select, candidates.map(report => ({
            id: report.id,
            name: report.work_date + ' · ' + report.description,
          })), candidates.length > 1 ? 'chooseReport' : '', ui);
          label.append(select);
          row.append(label);
          const attach = action(row, 'reportAttach', async current => {
            const chosen = select.value;
            if (!candidates.some(report => report.id === chosen)) return;
            select.disabled = true;
            try { await changeStatus(task, 'submitted', chosen, current); }
            finally { select.disabled = false; }
          });
          attach.disabled = !select.value;
          select.onchange = () => { attach.disabled = !select.value; };
        }
      }
    }
    if (manager && ['assigned', 'in_progress'].includes(task.status)) {
      action(row, 'cancel', current => changeStatus(task, 'cancelled', null, current));
    }
    showHistory(row, task);
    return row;
  }

  async function reload({ draftPriority } = {}) {
    const request = ++generation;
    const { user, profile, projects } = getState();
    ui.clear(feedback);
    form.classList.add('hidden');
    priority.disabled = true;
    priority.closest('label').classList.add('hidden');
    list.replaceChildren();
    loadedPredecessors = null;
    if (!user || !profile?.active || !projects.length) {
      ui.text(feedback, 'noProjects');
      project.replaceChildren();
      priorityScope = undefined;
      priority.value = 'normal';
      return;
    }

    const manager = ['owner', 'foreman'].includes(profile.role);
    fill(project, projects);
    const projectId = project.value;
    const nextPriorityScope = manager ? JSON.stringify([user.id,profile.role,projectId]) : null;
    const keepUrgent = nextPriorityScope && priorityScope === nextPriorityScope &&
      (draftPriority ?? priority.value) === 'urgent';
    priorityScope = nextPriorityScope;
    priority.value = keepUrgent ? 'urgent' : 'normal';
    ui.text(feedback, 'loading');
    const loadTasks = async () => {
      const fields = 'id,project_id,zone_id,assigned_to,title,due_on,status,report_id,instruction_text,' +
        'report:sbuild_work_reports!sbuild_work_assignments_report_id_fkey(status),' +
        'acknowledgement:sbuild_work_assignment_acknowledgements(acknowledged_at)';
      const fetchTasks = columns => sb.from(table).select(columns).eq('project_id', projectId)
        .order('created_at', { ascending: false }).limit(100);
      const optionalFields = new Set(['predecessor_assignment_id', 'priority']);
      let result;
      for (;;) {
        result = await fetchTasks([fields, ...optionalFields].join(','));
        const missing = result.error?.code === '42703' && [...optionalFields]
          .find(field => result.error.message?.includes(field));
        if (!missing) break;
        optionalFields.delete(missing);
      }
      return { ...result, hasPredecessorField: optionalFields.has('predecessor_assignment_id'),
        hasPriorityField: optionalFields.has('priority') };
    };
    const [tasks, zoneRows, rosterRows, reports] = await Promise.all([
      loadTasks(),
      sb.from('sbuild_zones').select('id,name,parent_id').eq('project_id', projectId).order('name'),
      manager ? sb.rpc('sbuild_work_assignment_roster', { p_project_id: projectId }) : { data: [] },
      sb.from(reportTable).select('id,zone_id,description,work_date').eq('project_id', projectId)
        .eq('worker_id', user.id).eq('status', 'submitted').order('work_date', { ascending: false }).limit(100),
    ]);
    if (request !== generation) return;
    const error = tasks.error || zoneRows.error || rosterRows.error || reports.error;
    if (error) {
      ui.text(feedback, 'unavailable', { message: error.message });
      return;
    }

    const zones = zoneLabels(zoneRows.data || []);
    const roster = new Map((rosterRows.data || []).map(row => [row.user_id, row.full_name || 'Працівник']));
    form.classList.toggle('hidden', !manager);
    if (manager) {
      priority.disabled = !tasks.hasPriorityField;
      if (priority.disabled) priority.value = 'normal';
      priority.closest('label').classList.toggle('hidden', priority.disabled);
      fill(form.elements.zone_id, zones, 'chooseZone', ui);
      fill(form.elements.assigned_to, [...roster].map(([id, name]) => ({ id, name })), 'chooseWorker', ui);
    }
    const scope = tasks.hasPredecessorField ? {
      project: projectId, actor: user.id, tasks: new Map((tasks.data || []).map(task => [task.id, task])),
    } : null;
    loadedPredecessors = scope;
    updateCreationPredecessors();
    const availableReports = (reports.data || []).filter(report => !(tasks.data || [])
      .some(task => task.report_id === report.id));
    const zoneNames = new Map(zones.map(zone => [zone.id, zone.name]));
    const rows = (tasks.data || []).map(task => renderTask(task, user, manager, roster, zoneNames, availableReports, scope));
    list.replaceChildren(...rows);
    if (rows.length) ui.clear(feedback);
    else ui.text(feedback, 'empty');
  }

  const load = options => reload(options).catch(() => {
    ui.text(feedback, 'loadFailed');
  });

  form.elements.zone_id.addEventListener('change', updateCreationPredecessors);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = form.querySelector('button[type="submit"]');
    if (submit.disabled) return;
    submit.disabled = true;
    const { user } = getState();
    const projectId = project.value;
    const current = () => user?.id === getState().user?.id && projectId === project.value;
    const capture = () => JSON.stringify([[...new FormData(form)], catalog.value]);
    const submitted = capture();
    const values = Object.fromEntries(new FormData(form));
    try {
      if (values.priority !== 'urgent') delete values.priority;
      if (!values.predecessor_assignment_id) delete values.predecessor_assignment_id;
      else if (!loadedPredecessors || loadedPredecessors.project !== projectId ||
        !predecessorOptions(loadedPredecessors, values.zone_id).some(option => option.id === values.predecessor_assignment_id)) {
        ui.text(feedback, 'badPredecessor');
        return;
      }
      const { error } = await sb.from(table).insert({
        ...values, project_id: projectId, title: values.title.trim(),
        instruction_text: values.instruction_text.trim(), due_on: values.due_on || null,
      });
      if (!current()) return;
      if (error) ui.plain(feedback, error.message);
      else {
        const edited = capture() !== submitted;
        const draftPriority = edited ? priority.value : undefined;
        if (!edited) form.reset();
        await load({ draftPriority });
        if (current()) ui.text(feedback, 'created');
      }
    } catch {
      if (current()) ui.text(feedback, 'createFailed');
    } finally {
      submit.disabled = false;
    }
  });
  panel.addEventListener('toggle', () => { viewRevision += 1; if (panel.open) load(); });
  panel.querySelector('#assignmentReload').addEventListener('click', load);
  project.addEventListener('change', () => { viewRevision += 1; load(); });
  return { reset };
}
