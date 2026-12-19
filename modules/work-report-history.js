const labels = {
  status: 'Стан', description: 'Опис', quantity: 'Обсяг', unit: 'Одиниця',
  return_reason: 'Причина повернення', work_date: 'Дата робіт',
  worker_rate: 'Розцінка виконавця', client_rate: 'Розцінка замовника',
  foreman_approved_by: 'Перевірив виконроб', owner_approved_by: 'Остаточно погодив'
};

export function mountWorkReportHistory(row, report, { sb, canRead }) {
  const doc = row.ownerDocument;
  const details = doc.createElement('details');
  const summary = doc.createElement('summary');
  summary.textContent = 'Журнал звіту';
  const status = doc.createElement('p');
  status.setAttribute('role', 'status');
  const list = doc.createElement('ol');
  const more = doc.createElement('button');
  more.type = 'button';
  more.textContent = 'Показати попередні записи';
  more.hidden = true;
  details.append(summary, status, list, more);
  row.append(details);
  let generation = 0;
  let inFlight = -1;
  let cursor;
  const pageSize = 30;
  const value = field => field == null ? '—' : typeof field === 'object' ? JSON.stringify(field) : String(field);
  async function load() {
    if (!canRead() || !details.isConnected || !details.open || inFlight === generation) return;
    const request = ++generation;
    inFlight = request;
    if (doc.activeElement === more) more.setAttribute('aria-disabled', 'true');
    else more.disabled = true;
    status.textContent = 'Завантажуємо журнал…';
    try {
      let query = sb.from('sbuild_work_report_history').select('id,actor_id,action,recorded_at,changes')
        .eq('report_id', report.id).order('id', { ascending: false }).limit(pageSize);
      if (cursor !== undefined) query = query.lt('id', cursor);
      const { data, error } = await query;
      if (request !== generation || !canRead() || !details.isConnected || !details.open) return;
      if (error || !Array.isArray(data)) throw error || new Error();
      let firstNew;
      for (const event of data) {
        const item = doc.createElement('li');
        const terms = doc.createElement('dl');
        const date = new Date(event.recorded_at);
        const when = Number.isNaN(date.valueOf()) ? '' : date.toLocaleString('uk-UA', { timeZone: 'Europe/Kyiv' });
        const action = { insert: 'Створено', update: 'Змінено', delete: 'Видалено' }[event.action];
        item.append([when, action, event.actor_id || 'Система'].filter(Boolean).join(' · '));
        for (const [key, change] of Object.entries(event.changes ?? {})) {
          const term = doc.createElement('dt');
          const description = doc.createElement('dd');
          term.textContent = Object.hasOwn(labels, key) ? labels[key] : key;
          description.textContent = value(change.before) + ' → ' + value(change.after);
          terms.append(term, description);
        }
        item.append(terms);
        list.append(item);
        firstNew ??= item;
      }
      cursor = data.at(-1)?.id ?? cursor;
      const exhausted = data.length !== pageSize;
      if (exhausted && doc.activeElement === more) {
        const event = firstNew ?? list.lastElementChild;
        if (event) {
          event.tabIndex = -1;
          event.focus();
        } else summary.focus();
      }
      more.hidden = exhausted;
      status.textContent = list.childElementCount ? '' : 'Зафіксованих змін ще немає.';
    } catch {
      if (request === generation && canRead() && details.isConnected && details.open) {
        status.textContent = 'Не вдалося завантажити журнал. Закрийте й відкрийте його повторно.';
      }
    } finally {
      if (request === generation) {
        inFlight = -1;
        more.removeAttribute('aria-disabled');
        more.disabled = false;
      }
    }
  }
  details.addEventListener('toggle', () => {
    generation++;
    cursor = undefined;
    more.removeAttribute('aria-disabled');
    more.disabled = false;
    list.replaceChildren();
    more.hidden = true;
    if (details.open) void load();
  });
  more.onclick = load;
}
