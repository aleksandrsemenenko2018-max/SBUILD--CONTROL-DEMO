import { mountClientReportReceipts, documentLabel } from './client-report-receipts.js';

export function publishedReceiptImages(rows) {
  if (!Array.isArray(rows) || rows.length > 4_000) throw new Error('Некоректний список опублікованих чеків.');
  const decoded = rows.map(({ receipt_date: date, image_base64: value, document_type: type }) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || typeof value !== 'string' ||
        value.length > 699_052 || !/^iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(value)) {
      throw new Error('Некоректне зображення опублікованого чека.');
    }
    return { bytes: Uint8Array.from(atob(value), char => char.charCodeAt(0)), date, caption: documentLabel(type).approved };
  });
  return decoded.map(({ bytes, date, caption }) => ({
    src: URL.createObjectURL(new Blob([bytes], { type: 'image/png' })),
    caption: caption + ' · ' + date,
  }));
}

function asBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(new Error('Не вдалося підготувати документ.'));
    reader.readAsDataURL(blob);
  });
}

export function mountOperationPublication({ root, db, getContext, readCharges, download, refreshReport }) {
  const load = root.querySelector('[data-publication-load]');
  const submit = root.querySelector('[data-publication-submit]');
  const operations = root.querySelector('select');
  const workType = root.querySelector('[data-publication-work-type]');
  const charges = root.querySelector('[data-publication-charges]');
  const status = root.querySelector('[data-publication-status]');
  let revision = 0;
  let selectedReceipts = [];
  let loaded = null;
  const receiptPanel = root.querySelector('[data-publication-receipts]');
  const receiptSelector = mountClientReportReceipts(receiptPanel, {
    isOwner: () => Boolean(getContext()),
    list: async (project, start) => {
      const args = { project, start_day: start, end_day: loaded.end };
      let { data, error } = await db.rpc('sbuild_client_operation_document_candidates', args, { get: true });
      if (error?.code === 'PGRST202') {
        ({ data, error } = await db.rpc('sbuild_client_operation_receipt_candidates', args, { get: true }));
      }
      if (error) throw error;
      return data;
    },
    download,
    onChange: next => { selectedReceipts = next; },
  });

  function reset() {
    revision++;
    loaded = null;
    workType.value = '';
    operations.replaceChildren(new Option('Оберіть операцію', ''));
    operations.disabled = false;
    charges.replaceChildren();
    receiptSelector.setContext(null);
    status.textContent = '';
    submit.disabled = true;
    load.disabled = false;
  }

  const stillCurrent = (request, context) => {
    let current;
    try { current = getContext(); } catch { return false; }
    return request === revision && current?.project === context.project &&
      current?.start === context.start && current?.end === context.end;
  };

  load.onclick = async () => {
    reset();
    let context;
    try {
      context = getContext();
      if (!context) throw new Error('Оберіть об’єкт і період у режимі власника.');
    } catch (error) {
      status.textContent = error.message;
      return;
    }
    const request = revision;
    load.disabled = true;
    try {
      const project = context.project;
      const [{ data, error }, available] = await Promise.all([
        db.rpc('sbuild_client_operations_for_review', { project }, { get: true }),
        readCharges(project, context),
      ]);
      if (error) throw error;
      if (!stillCurrent(request, context)) return;
      for (const operation of data.filter(row => row.reviewed_at && !row.published_at)) {
        operations.add(new Option(operation.description, operation.operation_id));
      }
      for (const charge of available ?? []) {
        const label = document.createElement('label');
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.value = charge.id;
        label.append(checkbox, ' ' + charge.charge_date + ' · ' + charge.description);
        charges.append(label);
      }
      loaded = context;
      receiptSelector.setContext({ projectId: project, start: context.start });
      submit.disabled = operations.options.length < 2;
      status.textContent = submit.disabled ? 'Немає погоджених операцій для публікації.' : '';
    } catch (error) {
      if (stillCurrent(request, context)) status.textContent = error.message;
    } finally {
      if (request === revision) load.disabled = false;
    }
  };

  operations.addEventListener('change', () => {
    if (!loaded || operations.disabled) return;
    const hasExtras = workType.value.trim() || charges.querySelector('input:checked') ||
      selectedReceipts.length || receiptPanel.open;
    workType.value = '';
    for (const box of charges.querySelectorAll('input:checked')) box.checked = false;
    // An approval of a document copy belongs to the operation it was reviewed for.
    receiptSelector.setContext({ projectId: loaded.project, start: loaded.start });
    if (hasExtras) status.textContent = 'Операцію змінено. За потреби виберіть вид роботи, доплати й документи знову.';
  });

  submit.onclick = async () => {
    if (!loaded || !operations.value || submit.disabled) return;
    const context = loaded;
    const request = revision;
    const operation = operations.value;
    const receiptSelection = selectedReceipts;
    const label = workType.value.trim();
    if (receiptSelection.length > 4 || receiptSelection.some(item => item.blob.size > 512 * 1024)) {
      status.textContent = 'Дозволено до чотирьох документів розміром до 512 КіБ кожен.';
      return;
    }
    const chargeIds = [...charges.querySelectorAll('input:checked')].map(input => input.value);
    submit.disabled = load.disabled = operations.disabled = true;
    try {
      const receipts = await Promise.all(receiptSelection.map(async ({ id, blob }) => ({
        receipt_id: id, image_base64: await asBase64(blob),
      })));
      if (!stillCurrent(request, context)) return;
      if (receiptSelection !== selectedReceipts || operation !== operations.value || label !== workType.value.trim() ||
          JSON.stringify(chargeIds) !== JSON.stringify([...charges.querySelectorAll('input:checked')].map(input => input.value))) {
        status.textContent = 'Вибір змінився. Перевірте й повторіть.';
        return;
      }
      const { data, error } = await db.rpc(label ? 'sbuild_publish_client_operation_v2' : 'sbuild_publish_client_operation', {
        operation, start_day: context.start, end_day: context.end, charge_ids: chargeIds, p_receipts: receipts,
        ...(label ? { p_work_type: label } : {}),
      });
      if (error) throw error;
      if (!stillCurrent(request, context)) return;
      if (data === true) {
        reset();
        status.textContent = 'Операцію опубліковано.';
        await refreshReport();
      } else if (data === false) {
        status.textContent = 'Операцію вже опубліковано. Повторний запис не створено.';
      } else {
        status.textContent = 'Сервер не підтвердив публікацію. Перевірте стан або повторіть спробу.';
      }
    } catch (error) {
      if (stillCurrent(request, context)) status.textContent = error.message;
    } finally {
      if (request === revision) submit.disabled = load.disabled = operations.disabled = false;
    }
  };
  reset();
  return { reset };
}
