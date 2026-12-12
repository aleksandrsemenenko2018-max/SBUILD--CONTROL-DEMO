const prefix = 'sbuild:report-draft:v1:';
const units = new Set(['м²', 'м.п.', 'м³', 'шт']);
const maxMeasures = 20;

export function mountReportDraft({ form, measureBox, addMeasure, loadZones, save, restore, remove, status }) {
  const project = form.querySelector('#reportProject');
  const zone = form.querySelector('#reportZone');
  const description = form.elements.description;
  let actor = null;
  let revision = 0;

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
          data.measures.length > 0 && data.measures.length <= maxMeasures &&
          data.measures.every(row => units.has(row.unit) && /^\d{0,12}(?:\.\d{0,2})?$/.test(row.quantity))) {
        return data;
      }
    } catch {}
    return null;
  }

  function sync(message = '') {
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
    form.reset();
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
    const quantities = data.getAll('quantity');
    const measures = data.getAll('unit').map((unit, index) => ({ unit, quantity: quantities[index] }));
    if (measures.length > maxMeasures ||
        !measures.every(row => units.has(row.unit) && /^\d{0,12}(?:\.\d{0,2})?$/.test(row.quantity))) {
      sync('Чернетка підтримує до 20 обсягів і не більш як два десяткові знаки.');
      return;
    }
    try {
      sessionStorage.setItem(id, JSON.stringify({ description: description.value, zone: zone.value, measures }));
      revision++;
      sync('Чернетку збережено в цій вкладці без розцінок і файлів.');
    } catch {
      sync('Браузер не дозволив зберегти чернетку.');
    }
  };

  restore.onclick = async () => {
    const draft = read();
    if (!draft) return;
    const id = key();
    const request = ++revision;
    const hasSavedZone = () => Array.from(zone.options).some(option => option.value === draft.zone);
    // Project switching clears these options synchronously. A missing saved zone is
    // the only case that has to wait for the network before restoring the form.
    if (draft.zone && !hasSavedZone()) {
      await loadZones().catch(() => {});
      if (request !== revision || key() !== id) return;
    }
    description.value = draft.description;
    form.elements.worker_rate.value = '';
    form.elements.client_rate.value = '';
    zone.value = draft.zone && hasSavedZone() ? draft.zone : '';
    measureBox.querySelectorAll('.measure-row:not(:first-child)').forEach(row => row.remove());
    for (const [index, measure] of draft.measures.entries()) {
      if (index) addMeasure();
      const row = measureBox.querySelectorAll('.measure-row')[index];
      row.querySelector('[name=unit]').value = measure.unit;
      row.querySelector('[name=quantity]').value = measure.quantity;
    }
    sync(draft.zone && !zone.value
      ? 'Чернетку відновлено. Виберіть доступну зону повторно.'
      : 'Чернетку відновлено. Перевірте дані перед поданням.');
  };

  remove.onclick = () => { revision++; complete(); };
  form.addEventListener('input', () => { revision++; });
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
    setActor(id) {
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
