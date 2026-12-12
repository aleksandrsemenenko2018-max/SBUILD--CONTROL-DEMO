import { canonicalEstimateUnit } from './pdf-estimate.js';

export function reviewedDraftRows(rows) {
  const selected = rows.filter(row => row.approved);
  if (!selected.length || selected.length > 1000) throw new Error('Позначте від 1 до 1000 перевірених позицій.');
  return selected.map(row => {
    const label = String(row.label ?? '').trim();
    const unit = canonicalEstimateUnit(String(row.unit ?? ''));
    const quantity = Number(row.quantity);
    const source = String(row.basis?.description ?? row.draftSource ?? '').trim();
    const page = row.page ?? null;
    if (!label || label.length > 240 || !unit || unit.length > 32 || !Number.isFinite(quantity) || quantity <= 0 ||
        quantity > 1e12 || !['work', 'material'].includes(row.kind) ||
        source.length > 400 || (page !== null && (!Number.isInteger(page) || page < 1 || page > 2147483647))) {
      throw new Error('Перевірте назву, тип, одиницю, обсяг і джерело вибраних позицій.');
    }
    return { label, unit, quantity, kind: row.kind, page, source };
  });
}

export function mountEstimateReviewDraft({ db, panel, getState, getRows, openRows }) {
  const project = panel.querySelector('select');
  const open = panel.querySelector('[data-estimate-open]');
  const save = panel.querySelector('[data-estimate-save]');
  const feedback = panel.querySelector('[role=status]');
  let actor = null;
  let generation = 0;
  let revision = null;
  let pending = null;
  let busy = false;
  const rowProjects = new WeakMap();

  function controls() {
    open.disabled = busy || !project.value;
    save.disabled = busy || !project.value || revision === null;
  }

  function resetSelection() {
    generation++;
    revision = null;
    pending = null;
    busy = false;
    feedback.textContent = project.value ? 'Спочатку перевірте поточну версію чернетки.' : '';
    controls();
  }

  function sync() {
    const state = getState();
    const nextActor = state.profile?.active && ['owner', 'foreman'].includes(state.profile.role)
      ? state.user?.id ?? null : null;
    const previousProject = nextActor === actor ? project.value : '';
    const previousActor = actor;
    actor = nextActor;
    panel.hidden = actor === null;
    const projects = actor ? state.projects : [];
    project.replaceChildren(new Option('Оберіть об’єкт', ''), ...projects.map(item => new Option(item.name, item.id)));
    if (projects.some(item => item.id === previousProject)) project.value = previousProject;
    if (actor !== previousActor || project.value !== previousProject) resetSelection();
    else controls();
  }

  project.addEventListener('change', resetSelection);

  open.addEventListener('click', async () => {
    if (!actor || !project.value || busy) return;
    const request = ++generation;
    const pid = project.value;
    const editor = JSON.stringify(getRows());
    busy = true;
    controls();
    try {
      const { data, error } = await db.from('sbuild_estimate_review_drafts').select('project_id,revision,rows')
        .eq('project_id', pid).order('revision', { ascending: false }).limit(1).maybeSingle();
      if (request !== generation) return;
      if (error) throw error;
      if (data && (data.project_id !== pid || !Number.isSafeInteger(data.revision) || data.revision < 1 ||
          !Array.isArray(data.rows))) throw new Error('Невірна відповідь сервера.');
      if (JSON.stringify(getRows()) !== editor) {
        feedback.textContent = 'Редактор змінився під час завантаження. Відкрийте версію ще раз.';
        return;
      }
      if (data && getRows().length && !window.confirm('Замінити рядки редактора збереженою версією чернетки?')) return;
      if (data) {
        openRows(data.rows);
        for (const row of getRows()) rowProjects.set(row, pid);
      }
      revision = data?.revision ?? 0;
      pending = null;
      feedback.textContent = revision ? 'Відкрито версію ' + revision + '.' : 'Проєкт ще не має чернетки.';
    } catch (error) {
      if (request === generation) feedback.textContent = error.message || 'Не вдалося відкрити чернетку.';
    } finally {
      if (request === generation) { busy = false; controls(); }
    }
  });

  save.addEventListener('click', async () => {
    if (!actor || !project.value || busy || revision === null) return;
    const pid = project.value;
    const selected = getRows().filter(row => row.approved);
    if (selected.some(row => rowProjects.has(row) && rowProjects.get(row) !== pid)) {
      feedback.textContent = 'Вибрані позиції належать чернетці іншого об’єкта.';
      return;
    }
    let rows;
    try { rows = reviewedDraftRows(selected); }
    catch (error) { feedback.textContent = error.message; return; }
    const signature = JSON.stringify(rows);
    if (pending?.signature === signature && pending.saved) return;
    if (pending?.signature !== signature) pending = { signature, key: crypto.randomUUID() };
    const request = ++generation;
    for (const row of selected) rowProjects.set(row, pid);
    busy = true;
    controls();
    try {
      const { data, error } = await db.rpc('sbuild_save_estimate_review_draft', {
        p_project_id: pid, p_expected_revision: revision, p_request_id: pending.key, p_rows: rows,
      });
      if (request !== generation) return;
      if (error?.code === '40001') {
        revision = null;
        pending = null;
        feedback.textContent = 'Чернетку вже змінено. Відкрийте поточну версію перед збереженням.';
        return;
      }
      if (error) throw error;
      if (!Number.isSafeInteger(data) || data < 1) throw new Error('Сервер не підтвердив версію.');
      revision = data;
      pending.saved = true;
      feedback.textContent = 'Збережено версію ' + revision + '.';
    } catch (error) {
      if (request === generation) feedback.textContent = error.message || 'Не вдалося зберегти чернетку.';
    } finally {
      if (request === generation) { busy = false; controls(); }
    }
  });

  controls();
  return { sync };
}
