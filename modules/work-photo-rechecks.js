import { localizedUi } from './app-language.js';

const states = new Set(['pending','submitted','changes_requested','accepted']);
const allowedImages = new Map([['image/jpeg', 'jpg'], ['image/png', 'png'], ['image/webp', 'webp']]);
const recheckFields = 'report_id,project_id,next_assignment_id,reviewer_id,status,photo_id,review_note';

export function mountWorkPhotoRechecks(sb, getSession, getSelectedReport, readProof, reloadPhotoPanel) {
  const manager = document.getElementById('workPhotoRecheckManager');
  const queue = document.getElementById('workPhotoRecheckQueue');
  const queueTitle = queue.querySelector('summary');
  const ui = localizedUi(queue.ownerDocument, 'photoRecheck');
  const queueRows = queue.querySelector('[data-recheck-rows]');
  let managerVersion = 0;
  let queueVersion = 0;
  let queueLoaded = false;
  const pendingUploads = new Map();

  function make(tag, text) {
    const item = document.createElement(tag);
    if (text !== undefined) item.textContent = text;
    return item;
  }
  const translated = (tag,key,params) => {
    const item = make(tag);
    ui.text(item,key,params);
    return item;
  };
  function button(key, type = 'button') {
    const item = translated('button',key);
    item.type = type;
    return item;
  }
  function status(key) {
    const item = key ? translated('p',key) : make('p');
    item.role = 'status';
    return item;
  }
  function textInput(key, maxLength) {
    const element = make('label');
    const field = make('textarea');
    field.maxLength = maxLength;
    element.append(translated('span',key),field);
    return { element, field };
  }

  async function loadManager(report, requiresRecheck) {
    const version = ++managerVersion;
    manager.hidden = true;
    manager.replaceChildren();
    const session = getSession();
    if (!report || !session || !['owner', 'foreman'].includes(session.role)) return;
    const isCurrent = () => version === managerVersion && getSelectedReport() === report.id && getSession()?.id === session.id;
    const { data: handoff, error } = await sb.from('sbuild_work_photo_rechecks').select(recheckFields)
      .eq('report_id', report.id).maybeSingle();
    if (!isCurrent() || (!error && !handoff && !requiresRecheck)) return;
    manager.hidden = false;
    const message = status(error ? 'loadFailed' : states.has(handoff?.status) ? handoff.status : 'assignHint');
    manager.append(translated('h4','heading'), message);
    if (handoff?.review_note) manager.append(make('p', handoff.review_note));
    if (error || report.status === 'owner_approved') return;

    if (handoff?.status === 'submitted') {
      if (handoff.reviewer_id === session.id) {
        manager.append(translated('p','otherReviewer'));
        return;
      }
      const thumbnail = button('openPhoto');
      thumbnail.onclick = async () => {
        try {
          await readProof(handoff.photo_id);
        } catch {
          if (isCurrent()) ui.text(message,'openFailed');
        }
      };
      const { element, field } = textInput('reviewNote', 1000);
      const accept = button('accept');
      const revise = button('return');
      const review = async approved => {
        const note = field.value.trim();
        if (!approved && !note) {
          ui.text(message,'needNote');
          return;
        }
        accept.disabled = revise.disabled = true;
        try {
          const { error: reviewError } = await sb.rpc('sbuild_review_work_photo_recheck', {
            p_report_id: report.id, p_photo_id: handoff.photo_id, p_accept: approved, p_note: note,
          });
          if (!isCurrent()) return;
          if (reviewError) ui.text(message,'reviewFailed');
          else await reloadPhotoPanel();
        } finally {
          accept.disabled = revise.disabled = false;
        }
      };
      accept.onclick = () => review(true);
      revise.onclick = () => review(false);
      manager.append(thumbnail, element, accept, revise);
      return;
    }

    if (handoff?.status === 'accepted' || (!requiresRecheck && !handoff)) return;
    if (!report.zone_id) {
      ui.text(message,'needZone');
      return;
    }
    const { data: tasks, error: taskError } = await sb.from('sbuild_work_assignments').select('id,title,due_on')
      .eq('project_id', report.project_id).eq('zone_id', report.zone_id)
      .neq('assigned_to', report.worker_id).in('status', ['assigned', 'in_progress']).order('title').limit(100);
    if (!isCurrent()) return;
    if (taskError || !tasks?.length) {
      manager.append(translated('p','needTask'));
      return;
    }
    const form = make('form');
    const label = make('label');
    const select = make('select');
    select.required = true;
    const placeholder = new Option('', '');
    ui.text(placeholder,'chooseTask');
    select.append(placeholder);
    for (const task of tasks) select.append(new Option(task.due_on ? task.title + ' · ' + task.due_on : task.title, task.id));
    if (tasks.some(task => task.id === handoff?.next_assignment_id)) select.value = handoff.next_assignment_id;
    label.append(translated('span','nextTask'),select);
    const submit = button('assign', 'submit');
    form.append(label, submit);
    form.onsubmit = async event => {
      event.preventDefault();
      submit.disabled = true;
      try {
        const { error: assignError } = await sb.rpc('sbuild_assign_work_photo_recheck', {
          p_report_id: report.id, p_next_assignment_id: select.value,
        });
        if (!isCurrent()) return;
        if (assignError) ui.text(message,'assignFailed');
        else await reloadPhotoPanel();
      } finally {
        submit.disabled = false;
      }
    };
    manager.append(form);
  }

  function renderQueueRow(item, session, version) {
    const row = make('article');
    row.className = 'item';
    const title = item.sbuild_work_assignments?.title;
    row.append(title ? make('h4',title) : translated('h4','item'));
    const message = status(states.has(item.status) ? item.status : null);
    row.append(message);
    if (item.review_note) row.append(make('p', item.review_note));
    if (!['pending', 'changes_requested'].includes(item.status)) return row;

    const form = make('form');
    const fileLabel = make('label');
    const input = make('input');
    input.type = 'file';
    input.accept = [...allowedImages.keys()].join(',');
    input.setAttribute('capture', 'environment');
    input.required = true;
    fileLabel.append(translated('span','file'),input);
    const { element, field } = textInput('retakeNote', 1000);
    const submit = button('submit', 'submit');
    form.append(fileLabel, element, submit);
    form.onsubmit = async event => {
      event.preventDefault();
      if (submit.disabled) return;
      const file = input.files[0];
      const extension = allowedImages.get(file?.type);
      if (!extension || file.size < 1 || file.size > 15728640) {
        ui.text(message,'fileInvalid');
        return;
      }
      const isCurrent = () => version === queueVersion && getSession()?.id === session.id;
      const note = field.value.trim();
      const matchesDraft = () => isCurrent() && input.files[0] === file && field.value.trim() === note;
      const pending = pendingUploads.get(item.report_id);
      const attempt = pending?.file === file && pending?.note === note ? pending : {
        file, note, path: item.project_id + '/' + item.report_id + '/' + crypto.randomUUID() + '.' + extension,
      };
      pendingUploads.set(item.report_id, attempt);
      submit.disabled = true;
      try {
        if (!attempt.uploaded) {
          const storage = sb.storage.from('sbuild-work-photos');
          const { error } = await storage.upload(attempt.path, file, { contentType: file.type, upsert: false });
          if (!matchesDraft()) return;
          if (error) {
            const { data: exists } = await storage.exists(attempt.path);
            if (!matchesDraft()) return;
            if (!exists) {
              ui.text(message,'uploadFailed');
              return;
            }
          }
          attempt.uploaded = true;
        }
        if (!matchesDraft()) return;
        // Once registration starts, this submission can no longer be replaced.
        input.disabled = field.disabled = true;
        form.setAttribute('aria-busy', 'true');
        const { error } = await sb.rpc('sbuild_submit_work_photo_recheck', {
          p_report_id: item.report_id, p_storage_path: attempt.path, p_note: note,
        });
        if (!isCurrent()) return;
        if (error) {
          ui.text(message,'retrySave');
          return;
        }
        pendingUploads.delete(item.report_id);
        await loadQueue();
      } catch {
        if (matchesDraft()) ui.text(message,'submitFailed');
      } finally {
        input.disabled = field.disabled = submit.disabled = false;
        form.setAttribute('aria-busy', 'false');
      }
    };
    row.append(form);
    return row;
  }

  async function loadQueue() {
    const version = ++queueVersion;
    const session = getSession();
    if (!session) return;
    const { data, error } = await sb.from('sbuild_work_photo_rechecks')
      .select(recheckFields + ',sbuild_work_assignments!next_assignment_id(title)').eq('reviewer_id', session.id)
      .order('assigned_at', { ascending: false }).limit(100);
    if (version !== queueVersion || getSession()?.id !== session.id) return;
    queueLoaded = !error;
    const items = data || [];
    const pending = items.filter(item => ['pending', 'changes_requested'].includes(item.status)).length;
    ui.text(queueTitle,pending ? 'queueCount' : 'queue',{count:pending});
    queueRows.replaceChildren(...(items.length ? items.map(item => renderQueueRow(item, session, version))
      : [status(error ? 'queueFailed' : 'queueEmpty')]));
  }

  const refresh = queue.querySelector('[data-recheck-refresh]');
  ui.text(queueTitle,'queue');
  ui.text(refresh,'refresh');
  refresh.onclick = () => loadQueue();
  queue.addEventListener('toggle', () => { if (queue.open && !queueLoaded) void loadQueue(); });
  return {
    loadManager,
    loadQueue,
    reset() {
      managerVersion++;
      queueVersion++;
      queueLoaded = false;
      pendingUploads.clear();
      manager.hidden = true;
      manager.replaceChildren();
      queue.open = false;
      ui.text(queueTitle,'queue');
      queueRows.replaceChildren();
    },
  };
}
