import { translateAppText } from './app-language.js';

const prefix = 'sbuild:report-submission:v1:';
const versionRpc = 'sbuild_work_report_submission_version';
const submitRpc = 'sbuild_submit_work_reports_once';
const issueRpc = 'sbuild_submit_work_report_with_issue';
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const notice = (state, detail = '') => {
  const messageKey = 'reportSubmit.' + state;
  const messageParameters = { message: detail };
  return { messageKey, messageParameters, message: translateAppText('uk', messageKey, messageParameters) };
};


// The transport contract and stored messages stay unchanged. Translate only
// exact app-owned detail text at the UI boundary, preserving unknown server text.
function reportSubmissionDisplayKey(message) {
  return ['damaged', 'unknownVersion', 'queueSaveFailed', 'incompleteConfirmation']
    .map(key => 'reportSubmit.' + key)
    .find(key => translateAppText('uk', key) === message);
}

export function displayReportSubmissionState(i18n, node, {messageKey, messageParameters, message}) {
  if (!messageKey) { i18n.setPlainText(node, message); return; }
  const detailKey = reportSubmissionDisplayKey(messageParameters?.message);
  i18n.setText(node, messageKey, detailKey
    ? tr => ({...messageParameters, message:tr(detailKey)})
    : messageParameters);
}

export function displayReportSubmissionError(i18n, node, message, fallback) {
  const key = reportSubmissionDisplayKey(message);
  if (!key) { fallback(message); return; }
  i18n.setText(node, 'reportSubmit.knownError', tr => ({message:tr(key)}));
}

export function createReportSubmission({ sb, stageUnpriced=false, storage, getScope, onAcknowledged, onState, isOnline = () => navigator.onLine }) {
  let capability;
  const inFlight = new Map();
  const tickets = new Map();
  const confirmedCleanup = new Map();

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
    if (confirmedCleanup.has(key(getScope()))) {
      onState({ pending: true, busy: false, ...notice('cleanupPending') });
      return;
    }
    try {
      const pending = read(getScope());
      if (pending?.serverConfirmed === true) {
        onState({ pending: true, busy: false, ...notice('cleanupPending') });
        return;
      }
      onState({ pending: Boolean(pending), busy: Boolean(pending && inFlight.has(pending.itemKey)),
        ...(message ?? (pending ? notice('pending') : { message: '' })) });
    } catch {
      onState({ pending: true, busy: false, ...notice('damaged') });
    }
  }

  async function getCapability(actor) {
    if (capability?.actor === actor) return capability.value;
    const { data, error, status } = await sb.rpc(versionRpc, {}, { get: true });
    // The bundled client reports a fetch failure without an HTTP response as status 0.
    if (error && status === 0) return null;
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
      p_zone_id: first.zone_id ?? null,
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
      sync(notice('offline'));
      return;
    }
    inFlight.set(item.itemKey, item.args.p_submission_id);
    sync(notice('checking'));
    const volumeOnly=stageUnpriced && item.args.p_measures.some(m=>m.worker_rate==null||m.client_rate==null);
    let acknowledged = false;
    let message;
    try {
      const { data, error } = await sb.rpc(volumeOnly ? 'sbuild_submit_work_volumes_once' : item.args.p_issue ? issueRpc : submitRpc, item.args);
      if (firstAttempt && (/^(22|23|42)[0-9A-Z]{3}$/.test(error?.code ?? '') || item.args.p_issue && error?.code==='PGRST202')) {
        if (storage.getItem(item.itemKey) === item.raw) storage.removeItem(item.itemKey);
        tickets.delete(item.itemKey);
        message = notice('rejected', error.message ?? '');
        return;
      }
      const count = item.args.p_measures.length;
      if (error || !Array.isArray(data) || data.length !== count ||
          new Set(data).size !== count || data.some(id => !uuid.test(id))) {
        throw error ?? Error('Сервер не підтвердив усі позиції.');
      }
      acknowledged = true;
      try {
        if (storage.getItem(item.itemKey) === item.raw) storage.removeItem(item.itemKey);
      } catch {
        confirmedCleanup.set(item.itemKey,item.raw);
        try {
          if (storage.getItem(item.itemKey) === item.raw) {
            const marked = JSON.stringify({ args: item.args, draftSaved: item.draftSaved, serverConfirmed: true });
            storage.setItem(item.itemKey,marked);
            confirmedCleanup.set(item.itemKey,marked);
          }
        } catch {
          // Confirmation is still known in this module, but not across reload.
        }
      }
      tickets.delete(item.itemKey);
      if (getScope()?.actor === scope.actor) await onAcknowledged({ ...scope, count, ...(volumeOnly && {volumeOnly}), draftSaved: item.draftSaved, ticket });
    } catch (error) {
      message = acknowledged ? notice('refresh') : notice('retry', error?.message ?? '');
    } finally {
      inFlight.delete(item.itemKey);
      if (current(scope)) sync(message ?? notice(volumeOnly?'volumeOnly':'confirmed'));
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
      if (confirmedCleanup.has(key(scope))) { sync(); return; }
      const existing = read(scope);
      if (existing) {
        sync(notice('retryFirst'));
        return;
      }
      // Queue an explicitly submitted report before the network is available.
      // An offline command never takes the legacy INSERT path on reconnect.
      let staged = !isOnline();
      let deferred = false;
      if (!staged) {
        try {
          const supported = await getCapability(scope.actor);
          deferred = supported === null;
          staged = deferred || supported;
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
      if (stageUnpriced && rows.some(row=>row.worker_rate==null||row.client_rate==null)) staged=true;
      if (!staged && issue) {sync(notice('issueUnavailable')); return;}
      if (!staged) return { legacy: true };
      const item = queue(scope, rows, ticket.saved, issue);
      tickets.set(item.itemKey, ticket);
      if (deferred) {
        sync(notice('retry'));
        return;
      }
      await send(scope, item, ticket, true);
    },
    async retry() {
      const scope = getScope();
      const itemKey = key(scope);
      if (!itemKey) return;
      const item = confirmedCleanup.has(itemKey) ? null : read(scope);
      if (item?.serverConfirmed === true) confirmedCleanup.set(itemKey,item.raw);
      if (confirmedCleanup.has(itemKey)) {
        let cleared = false;
        try {
          const raw = storage.getItem(itemKey);
          if (raw === confirmedCleanup.get(itemKey)) { storage.removeItem(itemKey); cleared = true; }
          else cleared = raw === null;
          confirmedCleanup.delete(itemKey);
        } catch {}
        if (current(scope)) sync(cleared ? notice('confirmed') : undefined);
        return;
      }
      if (item) await send(scope, item, tickets.get(item.itemKey));
    }
  };
}
