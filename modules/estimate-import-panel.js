import {
  getEstimateImport, listEstimateImports, listEstimateImportVersions,
  normalizeEstimateImportRows, saveEstimateImport,
} from './estimate-import-api.js';

export function mountEstimateImportPanel({ db, panel, getState, editor }) {
  const control = key => panel.querySelector('[data-estimate-' + key + ']');
  const project = control('project');
  const imports = control('import');
  const version = control('version');
  const title = control('title');
  const create = control('new');
  const open = control('open');
  const save = control('save');
  const status = panel.querySelector('[role=status]');
  let actor = null;
  let generation = 0;
  let busy = false;
  let active = null;
  let pending = null;
  let conflict = false;

  function controls() {
    const available = Boolean(actor && project.value);
    for (const item of [imports, version, title, create, open, save]) item.disabled = busy || !available;
    open.disabled ||= !imports.value;
    save.disabled ||= conflict || Boolean(imports.value && imports.value !== active?.id);
    version.disabled ||= !imports.value;
  }

  const placeholder = (select, text) => select.replaceChildren(new Option(text, ''));

  function reset(clearRows) {
    generation++;
    busy = false;
    active = pending = null;
    conflict = false;
    title.value = '';
    placeholder(imports, 'Оберіть чернетку');
    placeholder(version, 'Остання версія');
    status.textContent = '';
    if (clearRows) editor.clear();
    controls();
  }

  function scope() {
    const { user, profile, projects } = getState();
    return profile?.active && profile.role === 'owner' && user?.id === actor &&
      projects.some(item => item.id === project.value) ? project.value : null;
  }

  async function run(operation) {
    const pid = scope();
    if (!pid || busy) return;
    const request = ++generation;
    const current = () => request === generation && scope() === pid;
    busy = true;
    controls();
    try { await operation(pid, current); }
    catch (error) {
      if (!current()) return;
      if (error.code === '40001') {
        conflict = true;
        pending = null;
        status.textContent = 'Чернетку вже змінено. Відкрийте останню версію перед збереженням.';
      } else {
        status.textContent = error.message || 'Не вдалося виконати операцію з чернеткою.';
      }
    } finally {
      if (current()) { busy = false; controls(); }
    }
  }

  async function refreshList(pid, current, selected = '') {
    const saved = await listEstimateImports(db, pid);
    if (!current()) return;
    if (!Array.isArray(saved) || saved.some(item => item.project_id !== pid)) throw new Error('Некоректний список чернеток.');
    imports.replaceChildren(new Option('Оберіть чернетку', ''), ...saved.map(item =>
      new Option(item.title + ' · v' + item.version, item.import_id)));
    if (saved.some(item => item.import_id === selected)) imports.value = selected;
  }

  async function refreshVersions(pid, current, id) {
    const history = id ? await listEstimateImportVersions(db, { projectId: pid, importId: id }) : [];
    if (!current()) return;
    if (!Array.isArray(history) || history.some(item => item.project_id !== pid || item.import_id !== id)) {
      throw new Error('Некоректний список версій.');
    }
    version.replaceChildren(new Option('Остання версія', ''), ...history.map(item =>
      new Option('Версія ' + item.version, String(item.version))));
  }

  function sync() {
    const { user, profile, projects } = getState();
    const next = profile?.active && profile.role === 'owner' ? user?.id ?? null : null;
    const previous = project.value;
    const sameActor = next === actor;
    actor = next;
    panel.hidden = !actor;
    project.replaceChildren(new Option('Оберіть об’єкт', ''), ...(actor ? projects : []).map(item =>
      new Option(item.name, item.id)));
    if (sameActor && actor && projects.some(item => item.id === previous)) project.value = previous;
    if (!sameActor || previous !== project.value) {
      project.dataset.previous = project.value;
      reset(Boolean(previous));
    } else controls();
  }

  project.addEventListener('change', () => {
    const previous = project.dataset.previous;
    reset(Boolean(previous && previous !== project.value));
    project.dataset.previous = project.value;
    void run((pid, current) => refreshList(pid, current));
  });

  imports.addEventListener('change', () => {
    placeholder(version, 'Остання версія');
    const id = imports.value;
    void run((pid, current) => refreshVersions(pid, current, id));
  });

  create.addEventListener('click', () => {
    if (!scope() || busy) return;
    if (editor.rows().length && !window.confirm('Очистити редактор для нової чернетки?')) return;
    editor.clear();
    active = pending = null;
    conflict = false;
    title.value = '';
    imports.value = '';
    placeholder(version, 'Остання версія');
    status.textContent = 'Нова чернетка.';
    controls();
  });

  open.addEventListener('click', () => {
    const id = imports.value;
    if (!id) return;
    const requested = version.value ? Number(version.value) : undefined;
    const before = JSON.stringify(editor.rows());
    void run(async (pid, current) => {
      const document = await getEstimateImport(db, { projectId: pid, importId: id, version: requested });
      if (!current()) return;
      if (!document) throw new Error('Версію чернетки не знайдено.');
      if (document.project_id !== pid || document.import_id !== id || !Number.isSafeInteger(document.version) ||
          document.version < 1 || (requested !== undefined && document.version !== requested) ||
          !Array.isArray(document.rows)) throw new Error('Некоректна версія чернетки.');
      if (JSON.stringify(editor.rows()) !== before) throw new Error('Редактор змінився. Відкрийте версію ще раз.');
      if (editor.rows().length && !window.confirm('Замінити рядки редактора збереженою версією?')) return;
      editor.replace(document.rows);
      title.value = document.title;
      active = { id: document.import_id, version: document.version };
      pending = null;
      conflict = false;
      status.textContent = 'Відкрито версію ' + active.version + '.';
    });
  });

  save.addEventListener('click', () => {
    if (conflict || (imports.value && imports.value !== active?.id)) return;
    void run(async (pid, current) => {
      const name = title.value.trim();
      if (!name) throw new Error('Введіть назву чернетки.');
      const rows = normalizeEstimateImportRows(editor.rows());
      if (!rows.length) throw new Error('Додайте принаймні одну позицію.');
      const signature = JSON.stringify([name, rows]);
      if (pending?.signature === signature && pending.saved) return;
      if (pending?.signature !== signature) pending = {
        signature,
        args: { projectId: pid, importId: active?.id ?? pending?.args.importId ?? crypto.randomUUID(),
          operationId: crypto.randomUUID(), expectedVersion: active?.version ?? 0, title: name, rows },
      };
      const sent = pending.args;
      const saved = await saveEstimateImport(db, sent);
      if (!current()) return;
      if (saved?.project_id !== pid || saved.import_id !== sent.importId ||
          saved.version !== sent.expectedVersion + 1) throw new Error('Сервер не підтвердив версію чернетки.');
      active = { id: saved.import_id, version: saved.version };
      pending.saved = true;
      status.textContent = 'Збережено версію ' + saved.version + '.';
      try {
        await refreshList(pid, current, active.id);
        if (current()) await refreshVersions(pid, current, active.id);
      } catch {
        if (current()) status.textContent += ' Не вдалося оновити список версій.';
      }
    });
  });
  controls();
  return { sync };
}
