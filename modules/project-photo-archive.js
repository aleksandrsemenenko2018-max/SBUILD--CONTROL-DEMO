export function mountProjectPhotoArchive({ sb, panel, getScope, openPhoto }) {
  const form = panel.querySelector('form');
  const list = panel.querySelector('ol');
  const status = panel.querySelector('[role=status]');
  const next = panel.querySelector('[data-archive-next]');
  const pageSize = 30;
  let generation = 0;
  let cursor;
  let loading = false;

  function clear() {
    generation++;
    cursor = null;
    loading = false;
    list.replaceChildren();
    status.textContent = '';
    next.hidden = true;
    next.disabled = false;
  }
  function reset() {
    clear();
    panel.open = false;
    panel.hidden = !getScope();
  }

  async function load() {
    const scope = getScope();
    if (!scope || !panel.open || loading) return;
    const start = form.elements.start.value;
    const end = form.elements.end.value;
    if (!start || !end || end < start) {
      status.textContent = 'Оберіть коректний період.';
      return;
    }
    const request = generation;
    const current = () => {
      const active = getScope();
      return request === generation && panel.open && active?.actor === scope.actor && active.project === scope.project;
    };
    loading = next.disabled = true;
    const params = { p_project_id: scope.project, p_start: start, p_end: end, p_limit: pageSize };
    if (cursor) Object.assign(params, { p_before_created_at: cursor.created_at, p_before_id: cursor.id });
    try {
      const { data, error } = await sb.rpc('sbuild_private_project_photo_archive', params, { get: true });
      if (!current()) return;
      if (error || !Array.isArray(data)) throw new Error();
      for (const row of data) {
        if (typeof row.storage_path !== 'string' || !row.storage_path.startsWith(scope.project + '/' + row.report_id + '/')) continue;
        const item = panel.ownerDocument.createElement('li');
        const button = panel.ownerDocument.createElement('button');
        button.type = 'button';
        button.textContent = 'Відкрити фото';
        button.onclick = async () => {
          if (!current() || button.disabled) return;
          button.disabled = true;
          try { await openPhoto(row.storage_path, current); }
          catch { if (current()) status.textContent = 'Фото недоступне.'; }
          finally { button.disabled = false; }
        };
        item.append(row.created_at + ' · ' + row.stage + ' ', button);
        list.append(item);
      }
      cursor = data.at(-1) ?? cursor;
      next.hidden = data.length !== pageSize;
      status.textContent = list.childElementCount ? '' : 'За цей період фотографій немає.';
    } catch {
      if (current()) status.textContent = 'Не вдалося завантажити фотоархів.';
    } finally {
      if (current()) loading = next.disabled = false;
    }
  }
  form.oninput = clear;
  form.onsubmit = event => { event.preventDefault(); clear(); void load(); };
  next.onclick = load;
  panel.addEventListener('toggle', () => { if (!panel.open) clear(); });
  return { reset };
}
