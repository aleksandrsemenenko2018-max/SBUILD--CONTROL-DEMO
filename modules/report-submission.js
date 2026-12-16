const prefix = 'sbuild:report-submission:v1:';
const versionRpc = 'sbuild_work_report_submission_version';
const submitRpc = 'sbuild_submit_work_reports_once';
const issueRpc = 'sbuild_submit_work_report_with_issue';
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function createReportSubmission({ sb, storage, getScope, onAcknowledged, onState, isOnline = () => navigator.onLine }) {
  let capability;
  const inFlight = new Map();
  const tickets = new Map();

  function key(scope) {
    return scope?.actor && scope.projectId ? prefix + scope.actor + ':' + scope.projectId : null;
  }

  function read(scope) {
    const itemKey = key(scope);
    if (!itemKey) return null;
    const raw = storage.getItem(itemKey);
    if (raw === null) return null;
    const item = JSON.parse(raw);
    if (!item?.args || item.args.p_project_id !== scope.projectId ||
        !uuid.test(item.args.p_submission_id ?? '') || !Array.isArray(item.args.p_measures) ||
        !item.args.p_measures.length || item.args.p_measures.length > 50) {
      throw Error('Збережене надсилання пошкоджено. Перевірте звіти перед новим поданням.');
    }
    return { ...item, raw, itemKey };
  }

  function current(scope) {
    return getScope()?.actor === scope.actor && getScope()?.projectId === scope.projectId;
  }

  function sync(message) {
    try {
      const pending = read(getScope());
      onState({ pending: Boolean(pending), busy: Boolean(pending && inFlight.has(pending.itemKey)),
        message: message ?? (pending ? 'Є звіт, підтвердження якого ще не отримано.' : '') });
    } catch (error) {
      onState({ pending: true, busy: false, message: error.message });
    }
  }

  async function getCapability(actor) {
    if (capability?.actor === actor) return capability.value;
    const { data, error } = await sb.rpc(versionRpc, {}, { get: true });
    if (error && error.code !== 'PGRST202') throw error;
    if (!error && data !== 1) throw Error('Сервер повернув невідому версію подання звітів.');
    const value = !error;
    if (getScope()?.actor === actor) capability = { actor, value };
    return value;
  }

  function queue(scope, rows, draftSaved, issue) {
    const first = rows[0];
    const args = {
      p_project_id: scope.projectId,
      p_submission_id: crypto.randomUUID(),
      p_zone_id: first.zone_id,
      p_work_date: first.work_date,
      ...(issue ? { p_issue: issue } : {}),
      p_measures: rows.map(row => ({
        description: row.description,
        unit: row.unit,
        quantity: row.quantity,
        worker_rate: row.worker_rate,
        client_rate: row.client_rate,
        ...(row.estimate_item_id ? { estimate_item_id: row.estimate_item_id, catalog_id: row.catalog_id } : {})
      }))
    };
    const itemKey = key(scope);
    const raw = JSON.stringify({ args, draftSaved });
    try {
      storage.setItem(itemKey, raw);
    } catch {
      throw Error('Браузер не зберіг дані для безпечного повтору. Перевірте налаштування цієї вкладки.');
    }
    return { args, draftSaved, raw, itemKey };
  }

  async function send(scope, item, ticket, firstAttempt = false) {
    if (inFlight.has(item.itemKey) || !current(scope)) return;
    if (!isOnline()) {
      sync('Звіт збережено в цій вкладці. Надсилання продовжиться після відновлення зв’язку.');
      return;
    }
    inFlight.set(item.itemKey, item.args.p_submission_id);
    sync('Підтверджуємо надсилання звіту…');
    let acknowledged = false;
    let message;
    try {
      const { data, error } = await sb.rpc(item.args.p_issue ? issueRpc : submitRpc, item.args);
      if (firstAttempt && (/^(22|23|42)[0-9A-Z]{3}$/.test(error?.code ?? '') || item.args.p_issue && error?.code==='PGRST202')) {
        if (storage.getItem(item.itemKey) === item.raw) storage.removeItem(item.itemKey);
        tickets.delete(item.itemKey);
        message = 'Звіт відхилено. Перевірте дані перед поданням. ' + (error.message ?? '');
        return;
      }
      const count = item.args.p_measures.length;
      if (error || !Array.isArray(data) || data.length !== count ||
          new Set(data).size !== count || data.some(id => !uuid.test(id))) {
        throw error ?? Error('Сервер не підтвердив усі позиції.');
      }
      if (storage.getItem(item.itemKey) === item.raw) storage.removeItem(item.itemKey);
      acknowledged = true;
      tickets.delete(item.itemKey);
      if (getScope()?.actor === scope.actor) await onAcknowledged({ ...scope, count, draftSaved: item.draftSaved, ticket });
    } catch (error) {
      message = acknowledged ? 'Звіт подано. Оновіть список, щоб побачити його.'
        : 'Підтвердження не отримано. Повтор надішле той самий звіт. ' + (error?.message ?? '');
    } finally {
      inFlight.delete(item.itemKey);
      if (current(scope)) sync(message ?? 'Звіт підтверджено сервером.');
    }
  }

  return {
    sync,
    clearActor() {
      capability = undefined;
      tickets.clear();
      sync();
    },
    async submit(rows, ticket, issue) {
      const scope = getScope();
      if (!scope?.actor || rows[0]?.project_id !== scope.projectId || rows[0]?.worker_id !== scope.actor) return;
      const existing = read(scope);
      if (existing) {
        sync('Спочатку повторіть надсилання звіту, який очікує підтвердження.');
        return;
      }
      // Queue an explicitly submitted report before the network is available.
      // An offline command never takes the legacy INSERT path on reconnect.
      let staged = !isOnline();
      if (!staged) {
        try {
          staged = await getCapability(scope.actor);
        } catch (error) {
          if (isOnline()) throw error;
          // The read-only probe was interrupted after the user submitted.
          // Reuse the offline path, never the non-idempotent legacy route.
          staged = true;
        }
      }
      if (!current(scope)) return;
      if (read(scope)) {
        sync();
        return;
      }
      if (!staged && issue) {sync('Звіт із проблемою потребує оновлення серверного подання. Чернетку не надіслано.'); return;}
      if (!staged) return { legacy: true };
      const item = queue(scope, rows, ticket.saved, issue);
      tickets.set(item.itemKey, ticket);
      await send(scope, item, ticket, true);
    },
    async retry() {
      const scope = getScope();
      if (!key(scope)) return;
      const item = read(scope);
      if (item) await send(scope, item, tickets.get(item.itemKey));
    }
  };
}
