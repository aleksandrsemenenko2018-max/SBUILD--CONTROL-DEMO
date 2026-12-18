const prefix = 'sbuild:report-draft:v1:';
export const reportUnits = Object.freeze(['м²', 'м.п.', 'м³', 'шт', 'комплект', 'полюс']);
const units = new Set(reportUnits);
export const maxReportMeasures = 50;
const draftQuantity = /^\d{0,12}(?:\.\d{0,2})?$/;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function validMeasure(row) {
  return units.has(row?.unit) && draftQuantity.test(row.quantity) &&
    (row.description === undefined || typeof row.description === 'string' && row.description.length <= 150) &&
    (row.link === undefined || uuid.test(row.link?.estimate_item_id ?? '') &&
      (row.link.catalog_id === null || uuid.test(row.link.catalog_id ?? '')));
}

export function mountReportDraft({
  form, measureBox, addMeasure, loadZones, save, restore, remove, status, getMeasureLink, restoreMeasureLink
}) {
  const project = form.querySelector('#reportProject');
  const zone = form.querySelector('#reportZone');
  const description = form.elements.description;
  let actor = null;
  let revision = 0;
  let unconfirmedZone = null;
  let showingSaveFailure = false;
  let showingSaveConfirmation = false;
  const saveFailed = 'Браузер не дозволив зберегти чернетку.';
  const zoneRequired = 'Зону чернетки ще не підтверджено. Дочекайтеся завантаження або виберіть доступну зону.';

  function key(scope = project.value) {
    return actor && scope ? prefix + actor + ':' + scope : null;
  }

  function read() {
    const id = key();
    if (!id) return null;
    try {
      const data = JSON.parse(sessionStorage.getItem(id));
      if (data && typeof data.description === 'string' && data.description.length <= 150 &&
          typeof data.zone === 'string' && Array.isArray(data.measures) &&
          (!data.issue || typeof data.issue.title==='string' && data.issue.title.length<=120 &&
            typeof data.issue.description==='string' && data.issue.description.length<=2000) &&
          data.measures.length > 0 && data.measures.length <= maxReportMeasures && data.measures.every(validMeasure)) {
        return data;
      }
    } catch {}
    return null;
  }

  function sync(message = '', saveFailure = false) {
    showingSaveFailure = saveFailure;
    showingSaveConfirmation = false;
    const exists = Boolean(read());
    save.disabled = !key();
    restore.hidden = remove.hidden = !exists;
    status.textContent = message;
  }

  function complete() {
    const id = key();
    if (!id) return;
    try {
      sessionStorage.removeItem(id);
      sync();
    } catch {
      sync('Автоматичне очищення не вдалося. Видаліть чернетку вручну.');
    }
  }

  function resetFields(scope = '') {
    unconfirmedZone = null;
    form.reset();
    restoreMeasureLink?.(measureBox.firstElementChild);
    project.value = scope;
    zone.value = '';
    measureBox.querySelectorAll('.measure-row:not(:first-child)').forEach(row => row.remove());
  }

  function fingerprint() {
    return JSON.stringify([...new FormData(form)]);
  }

  function beginSubmission() {
    const id = key();
    if (!id) return null;
    if (unconfirmedZone) {
      sync(zoneRequired);
      return null;
    }
    let saved = null;
    try { saved = sessionStorage.getItem(id); } catch {}
    return { id, scope: project.value, revision, saved, fields: fingerprint() };
  }

  function isCurrentSubmission(ticket) {
    return key() === ticket.id && revision === ticket.revision && fingerprint() === ticket.fields;
  }

  function finishSubmission(ticket) {
    if (key(ticket.scope) !== ticket.id) return false;
    const current = isCurrentSubmission(ticket);
    let message = '';
    try {
      if (ticket.saved !== null && sessionStorage.getItem(ticket.id) === ticket.saved) sessionStorage.removeItem(ticket.id);
    } catch {
      message = 'Автоматичне очищення не вдалося. Видаліть чернетку вручну.';
    }
    if (current) {
      revision++;
      resetFields(ticket.scope);
      sync(message);
    } else if (key() === ticket.id) {
      const exists = Boolean(read());
      restore.hidden = remove.hidden = !exists;
    }
    return current;
  }

  save.onclick = () => {
    const id = key();
    if (!id) return;
    const data = new FormData(form);
    const title = data.get('report_issue_title');
    const detail = data.get('report_issue_body');
    const issue = title || detail ? { title: String(title || ''), description: String(detail || '') } : undefined;
    const quantities = data.getAll('quantity');
    const descriptions = data.getAll('measureDescription');
    const measures = data.getAll('unit').map((unit, index) => ({
      unit, quantity: quantities[index], description: descriptions[index] || undefined,
      link: getMeasureLink?.(measureBox.children[index], unconfirmedZone?.value ?? zone.value)
    }));
    if (measures.length > maxReportMeasures || !measures.every(validMeasure)) {
      sync('Чернетка підтримує до ' + maxReportMeasures + ' позицій і не більш як два десяткові знаки.');
      return;
    }
    try {
      // A pending submission may only clear the exact save it captured, even
      // when a subsequent deliberate save contains the same values.
      sessionStorage.setItem(id, JSON.stringify({ saveId: crypto.randomUUID(),
        description: description.value, zone: unconfirmedZone?.value ?? zone.value, measures, issue }));
      revision++;
      sync('Чернетку збережено в цій вкладці без розцінок і файлів.');
      showingSaveConfirmation = true;
    } catch {
      sync(saveFailed, true);
    }
  };

  restore.onclick = async () => {
    const draft = read();
    if (!draft) return;
    const id = key();
    revision++;
    const hasSavedZone = () => Array.from(zone.options).some(option => option.value === draft.zone);
    const available = !draft.zone || hasSavedZone();
    const pending = available ? null : { value: draft.zone };
    unconfirmedZone = pending;
    description.value = draft.description;
    if (form.elements.report_issue_title) form.elements.report_issue_title.value = form.elements.report_issue_title.matches?.(':disabled') ? '' : draft.issue?.title || '';
    if (form.elements.report_issue_body) form.elements.report_issue_body.value = form.elements.report_issue_body.matches?.(':disabled') ? '' : draft.issue?.description || '';
    form.elements.worker_rate.value = '';
    form.elements.client_rate.value = '';
    zone.value = available ? draft.zone : '';
    measureBox.querySelectorAll('.measure-row:not(:first-child)').forEach(row => row.remove());
    for (const [index, measure] of draft.measures.entries()) {
      if (index) addMeasure();
      const row = measureBox.querySelectorAll('.measure-row')[index];
      row.querySelector('[name=unit]').value = measure.unit;
      row.querySelector('[name=quantity]').value = measure.quantity;
      row.querySelector('[name=measureDescription]').value = measure.description || '';
      restoreMeasureLink?.(row, measure, draft.zone);
    }
    if (!pending) {
      sync('Чернетку відновлено. Перевірте дані перед поданням.');
      return;
    }

    sync('Чернетку відновлено. Завантажуємо зону.');
    await loadZones().catch(() => {});
    if (unconfirmedZone !== pending || key() !== id) return;
    const preserveSaveError = showingSaveFailure;
    if (!hasSavedZone()) {
      if (!preserveSaveError) sync(zoneRequired);
      return;
    }
    zone.value = pending.value;
    unconfirmedZone = null;
    // A zone read must not mask an explicit storage failure.
    if (!preserveSaveError) sync('Зону чернетки підтверджено. Перевірте дані перед поданням.');
  };

  remove.onclick = () => { revision++; complete(); };
  zone.addEventListener('change', () => {
    if (!unconfirmedZone || !zone.value) return;
    unconfirmedZone = null;
    sync('Зону чернетки вибрано. Перевірте дані перед поданням.');
  });
  form.addEventListener('input', ({ target }) => {
    revision++;
    if (showingSaveConfirmation && (target === zone ||
        ['description', 'unit', 'quantity', 'measureDescription', 'report_issue_title', 'report_issue_body'].includes(target?.name))) {
      sync('Попередню чернетку збережено. Нові зміни ще не збережено.');
    }
  });
  project.addEventListener('change', () => {
    const scope = project.value;
    revision++;
    resetFields(scope);
    sync();
  });
  sync();

  return {
    get revision() { return revision; },
    beginSubmission, isCurrentSubmission, finishSubmission,
    finishStoredSubmission(scope, saved) {
      const id = key(scope);
      if (id) finishSubmission({ id, scope, saved, revision: -1, fields: null });
    },
    setActor(id) {
      if (actor !== id) unconfirmedZone = null;
      actor = id;
      revision++;
      sync();
    },
    reset(clear) {
      let failed = false;
      if (actor && clear) {
        try {
          for (let index = sessionStorage.length - 1; index >= 0; index--) {
            const id = sessionStorage.key(index);
            if (id?.startsWith(prefix + actor + ':')) sessionStorage.removeItem(id);
          }
        } catch {
          failed = true;
        }
      }
      actor = null;
      revision++;
      resetFields();
      sync(failed ? 'Не вдалося очистити чернетку. Закрийте вкладку.' : '');
    },
  };
}
