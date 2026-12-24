import { localizedUi } from './app-language.js';

const labels = {
  status: 'fieldStatus', description: 'fieldDescription', quantity: 'fieldQuantity', unit: 'fieldUnit',
  return_reason: 'fieldReturnReason', work_date: 'fieldWorkDate',
  worker_rate: 'fieldWorkerRate', client_rate: 'fieldClientRate',
  foreman_approved_by: 'fieldForeman', owner_approved_by: 'fieldOwner'
};

export function mountWorkReportHistory(row, report, { sb, canRead }) {
  const doc = row.ownerDocument;
  const ui = localizedUi(doc, 'workReportJournal');
  const details = doc.createElement('details');
  const summary = doc.createElement('summary');
  ui.text(summary, 'title');
  const status = doc.createElement('p');
  status.setAttribute('role', 'status');
  const list = doc.createElement('ol');
  const more = doc.createElement('button');
  more.type = 'button';
  ui.text(more, 'more');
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
    ui.text(status, 'loading');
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
        const action = { insert: 'created', update: 'updated', delete: 'deleted' }[event.action];
        if (when) item.append(when, ' · ');
        if (action) {
          const caption = doc.createElement('span');
          ui.text(caption, action);
          item.append(caption, ' · ');
        }
        if (event.actor_id) item.append(event.actor_id);
        else {
          const system = doc.createElement('span');
          ui.text(system, 'system');
          item.append(system);
        }
        for (const [key, change] of Object.entries(event.changes ?? {})) {
          const term = doc.createElement('dt');
          const description = doc.createElement('dd');
          if (Object.hasOwn(labels, key)) ui.text(term, labels[key]);
          else term.textContent = key;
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
      if (list.childElementCount) ui.clear(status);
      else ui.text(status, 'empty');
    } catch {
      if (request === generation && canRead() && details.isConnected && details.open) {
        ui.text(status, 'unavailable');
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
