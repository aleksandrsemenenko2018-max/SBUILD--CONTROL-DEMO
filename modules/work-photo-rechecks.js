const stateLabels = {
  pending: 'Очікуємо фото наступного спеціаліста.',
  submitted: 'Фото на перевірці керівника.',
  changes_requested: 'Потрібно зробити нове фото.',
  accepted: 'Повторне фото прийнято. Цю вимогу виконано.',
};
const allowedImages = new Map([['image/jpeg', 'jpg'], ['image/png', 'png'], ['image/webp', 'webp']]);
const recheckFields = 'report_id,project_id,next_assignment_id,reviewer_id,status,photo_id,review_note';

export function mountWorkPhotoRechecks(sb, getSession, getSelectedReport, readProof, reloadPhotoPanel) {
  const manager = document.getElementById('workPhotoRecheckManager');
  const queue = document.getElementById('workPhotoRecheckQueue');
  const queueTitle = queue.querySelector('summary');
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
  function button(text, type = 'button') {
    const item = make('button', text);
    item.type = type;
    return item;
  }
  function status(text) {
    const item = make('p', text);
    item.role = 'status';
    return item;
  }
  function textInput(label, maxLength) {
    const element = make('label', label);
    const field = make('textarea');
    field.maxLength = maxLength;
    element.append(field);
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
    if (!isCurrent() || (!handoff && !requiresRecheck)) return;
    manager.hidden = false;
    const message = status(error ? 'Не вдалося завантажити повторну перевірку.' :
      stateLabels[handoff?.status] || 'Призначте наступного спеціаліста. Без прийнятого фото остаточне затвердження заблоковано.');
    manager.append(make('h4', 'Повторна перевірка прихованих робіт'), message);
    if (handoff?.review_note) manager.append(make('p', handoff.review_note));
    if (error || report.status === 'owner_approved') return;

    if (handoff?.status === 'submitted') {
      if (handoff.reviewer_id === session.id) {
        manager.append(make('p', 'Це фото має перевірити інший керівник.'));
        return;
      }
      const thumbnail = button('Переглянути надіслане повторне фото');
      thumbnail.onclick = async () => {
        try {
          await readProof(handoff.photo_id);
        } catch {
          if (isCurrent()) message.textContent = 'Не вдалося відкрити повторне фото.';
        }
      };
      const { element, field } = textInput('Коментар перевірки', 1000);
      const accept = button('Прийняти повторне фото');
      const revise = button('Повернути на повторне фото');
      const review = async approved => {
        const note = field.value.trim();
        if (!approved && !note) {
          message.textContent = 'Опишіть, що треба виправити.';
          return;
        }
        accept.disabled = revise.disabled = true;
        try {
          const { error: reviewError } = await sb.rpc('sbuild_review_work_photo_recheck', {
            p_report_id: report.id, p_photo_id: handoff.photo_id, p_accept: approved, p_note: note,
          });
          if (!isCurrent()) return;
          if (reviewError) message.textContent = reviewError.message;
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
      message.textContent = 'Для зв’язку з наступною роботою звіт має містити зону.';
      return;
    }
    const { data: tasks, error: taskError } = await sb.from('sbuild_work_assignments').select('id,title,due_on')
      .eq('project_id', report.project_id).eq('zone_id', report.zone_id)
      .neq('assigned_to', report.worker_id).in('status', ['assigned', 'in_progress']).order('title').limit(100);
    if (!isCurrent()) return;
    if (taskError || !tasks?.length) {
      manager.append(make('p', 'Потрібне активне завдання іншого виконавця в цій зоні.'));
      return;
    }
    const form = make('form');
    const label = make('label', 'Наступне завдання в цій зоні');
    const select = make('select');
    select.required = true;
    select.append(new Option('Оберіть завдання', ''));
    for (const task of tasks) select.append(new Option(task.due_on ? task.title + ' · ' + task.due_on : task.title, task.id));
    if (tasks.some(task => task.id === handoff?.next_assignment_id)) select.value = handoff.next_assignment_id;
    label.append(select);
    const submit = button('Призначити повторну перевірку', 'submit');
    form.append(label, submit);
    form.onsubmit = async event => {
      event.preventDefault();
      submit.disabled = true;
      try {
        const { error: assignError } = await sb.rpc('sbuild_assign_work_photo_recheck', {
          p_report_id: report.id, p_next_assignment_id: select.value,
        });
        if (!isCurrent()) return;
        if (assignError) message.textContent = assignError.message;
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
    row.append(make('h4', item.sbuild_work_assignments?.title || 'Повторна перевірка прихованої роботи'));
    const message = status(stateLabels[item.status]);
    row.append(message);
    if (item.review_note) row.append(make('p', item.review_note));
    if (!['pending', 'changes_requested'].includes(item.status)) return row;

    const form = make('form');
    const fileLabel = make('label', 'Повторне фото');
    const input = make('input');
    input.type = 'file';
    input.accept = [...allowedImages.keys()].join(',');
    input.setAttribute('capture', 'environment');
    input.required = true;
    fileLabel.append(input);
    const { element, field } = textInput('Коментар до повторного фото', 1000);
    const submit = button('Надіслати повторне фото', 'submit');
    form.append(fileLabel, element, submit);
    form.onsubmit = async event => {
      event.preventDefault();
      if (submit.disabled) return;
      const file = input.files[0];
      const extension = allowedImages.get(file?.type);
      if (!extension || file.size < 1 || file.size > 15728640) {
        message.textContent = 'Виберіть JPG, PNG або WebP до 15 МБ.';
        return;
      }
      const isCurrent = () => version === queueVersion && getSession()?.id === session.id;
      const note = field.value.trim();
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
          if (!isCurrent()) return;
          if (error && !(await storage.exists(attempt.path)).data) {
            message.textContent = 'Не вдалося завантажити фото. Переконайтеся, що оригінальне фото додано, та повторіть.';
            return;
          }
          attempt.uploaded = true;
        }
        if (!isCurrent()) return;
        const { error } = await sb.rpc('sbuild_submit_work_photo_recheck', {
          p_report_id: item.report_id, p_storage_path: attempt.path, p_note: note,
        });
        if (!isCurrent()) return;
        if (error) {
          message.textContent = 'Фото завантажено. Повторіть збереження: ' + error.message;
          return;
        }
        pendingUploads.delete(item.report_id);
        await loadQueue();
      } catch {
        if (isCurrent()) message.textContent = 'Не вдалося зберегти повторне фото. Спробуйте ще раз.';
      } finally {
        submit.disabled = false;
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
    queueTitle.textContent = 'Мої повторні перевірки' + (pending ? ' · ' + pending : '');
    queueRows.replaceChildren(...(items.length ? items.map(item => renderQueueRow(item, session, version))
      : [status(error ? 'Черга повторних перевірок недоступна.' : 'Призначених повторних перевірок немає.')]));
  }

  queue.querySelector('[data-recheck-refresh]').onclick = () => loadQueue();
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
      queueTitle.textContent = 'Мої повторні перевірки';
      queueRows.replaceChildren();
    },
  };
}
