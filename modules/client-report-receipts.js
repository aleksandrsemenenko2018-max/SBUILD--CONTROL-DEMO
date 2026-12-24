import { localizedUi, getAppLanguage } from './app-language.js';
import { privateReceiptMime } from './private-receipts.js';

export const documentLabels = Object.freeze({
  receipt: { name: 'Чек', preview: 'чек', approved: 'Погоджений чек' },
  invoice: { name: 'Рахунок', preview: 'рахунок', approved: 'Погоджений рахунок' },
  delivery_note: { name: 'Накладна', preview: 'накладну', approved: 'Погоджена накладна' }
});

export function documentLabel(type) {
  const key = type ?? 'receipt';
  if (!Object.hasOwn(documentLabels, key)) throw new Error('Некоректний тип документа.');
  return documentLabels[key];
}

export function clientReceiptImageMime(path, projectId) {
  const mime = privateReceiptMime(path, projectId);
  return mime?.startsWith('image/') && !path.slice(projectId.length + 1).includes('/') ? mime : null;
}

export function receiptMask(corner, end, width, height) {
  const x = Math.max(0, Math.floor(Math.min(corner.x, end.x)));
  const y = Math.max(0, Math.floor(Math.min(corner.y, end.y)));
  const right = Math.min(width, Math.ceil(Math.max(corner.x, end.x)));
  const bottom = Math.min(height, Math.ceil(Math.max(corner.y, end.y)));
  return right > x && bottom > y ? [x, y, right - x, bottom - y] : null;
}

export function mountClientReportReceipts(root, { list, download, isOwner, onChange }) {
  const ui = localizedUi(root.ownerDocument, 'clientReceiptReview');
  const status = root.querySelector('[data-receipt-status]');
  const rows = root.querySelector('[data-receipt-rows]');
  const selected = new Map();
  let context = null;
  let revision = 0;
  let loaded = false;
  let loading = false;

  function publish() { onChange([...selected.values()]); }

  function remove(id) {
    const old = selected.get(id);
    if (!old) return;
    selected.delete(id);
    publish();
    URL.revokeObjectURL(old.src);
  }

  function setContext(next) {
    revision++;
    context = next;
    root.hidden = !next;
    root.open = false;
    ui.clear(status);
    rows.replaceChildren();
    loaded = false;
    loading = false;
    const urls = [...selected.values()].map(item => item.src);
    selected.clear();
    publish();
    urls.forEach(url => URL.revokeObjectURL(url));
  }

  function show(record, index, current, projectId) {
    const type = documentLabel(record.document_type);
    const label = `${type.name} ${index + 1} · ${record.receipt_date}`;
    const row = document.createElement('article');
    const preview = document.createElement('button');
    preview.type = 'button';
    ui.text(preview, record.document_type ?? 'receipt', { count: index + 1, date: record.receipt_date });
    const message = document.createElement('p');
    message.setAttribute('role', 'status');
    row.append(preview, message);
    rows.append(row);
    const eligible = () => current === revision && root.open && row.isConnected && isOwner();

    preview.onclick = async () => {
      if (!eligible() || preview.disabled) return;
      preview.disabled = true;
      ui.text(message, 'loading');
      try {
        const mime = clientReceiptImageMime(record.storage_path, projectId);
        const blob = await download(record.storage_path);
        if (!eligible()) return;
        if (!mime || !blob?.size || blob.size > 10 * 1024 * 1024 || blob.type !== mime) {
          throw new Error('unsupported image');
        }
        const bitmap = await createImageBitmap(blob);
        const canvas = document.createElement('canvas');
        const drawing = canvas.getContext('2d', { alpha: false });
        try {
          if (!eligible()) return;
          if (!drawing) throw new Error('canvas unavailable');
          const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
          canvas.width = Math.max(1, Math.round(bitmap.width * scale));
          canvas.height = Math.max(1, Math.round(bitmap.height * scale));
          drawing.fillStyle = '#fff';
          drawing.fillRect(0, 0, canvas.width, canvas.height);
          drawing.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        } finally { bitmap.close(); }
        canvas.style.cssText = 'display:block;max-width:min(100%,420px);height:auto;touch-action:none;cursor:crosshair';
        const labelKey = 'clientReceiptReview.' + (record.document_type ?? 'receipt') + 'Label';
        const labelParams = { count: index + 1, date: record.receipt_date };
        if (!getAppLanguage(root.ownerDocument)?.setLabel(canvas, labelKey, labelParams)) canvas.setAttribute('aria-label', label);
        let corner = null;
        let maskRevision = 0;
        const approval = document.createElement('label');
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        const approvalLabel = document.createElement('span');
        ui.text(approvalLabel, 'approve');
        approval.append(checkbox, approvalLabel);
        const instructions = document.createElement('p');
        ui.text(instructions, 'privacy');
        row.insertBefore(instructions, message);
        row.insertBefore(canvas, message);
        row.insertBefore(approval, message);
        ui.clear(message);
        preview.hidden = true;

        const point = event => {
          const bounds = canvas.getBoundingClientRect();
          return {
            x: (event.clientX - bounds.left) * canvas.width / bounds.width,
            y: (event.clientY - bounds.top) * canvas.height / bounds.height,
          };
        };
        canvas.onpointerdown = event => {
          if (!eligible() || event.button !== 0 || corner) return;
          canvas.setPointerCapture(event.pointerId);
          corner = { ...point(event), pointer: event.pointerId };
        };
        canvas.onpointercancel = () => { corner = null; };
        canvas.onpointerup = event => {
          if (!eligible() || corner?.pointer !== event.pointerId) return;
          const mask = receiptMask(corner, point(event), canvas.width, canvas.height);
          corner = null;
          if (!mask) return;
          maskRevision++;
          checkbox.checked = false;
          remove(record.receipt_id);
          drawing.fillStyle = '#000';
          drawing.fillRect(...mask);
          ui.text(message, 'masked');
        };
        checkbox.onchange = async () => {
          const generation = ++maskRevision;
          if (!checkbox.checked || !eligible()) {
            remove(record.receipt_id);
            return;
          }
          const cleaned = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
          if (!eligible() || generation !== maskRevision || !checkbox.checked) {
            if (!eligible() && generation === maskRevision) checkbox.checked = false;
            return;
          }
          if (!cleaned) {
            checkbox.checked = false;
            ui.text(message, 'cannotPrepare');
            return;
          }
          selected.set(record.receipt_id, { id: record.receipt_id, blob: cleaned, src: URL.createObjectURL(cleaned), caption: label });
          publish();
          ui.text(message, 'added');
        };
      } catch {
        if (eligible()) ui.text(message, 'cannotLoad');
      } finally { preview.disabled = false; }
    };
  }

  root.addEventListener('toggle', async () => {
    if (!root.open || !context || !isOwner() || loaded || loading) return;
    const current = revision;
    const { projectId, start } = context;
    loading = true;
    ui.text(status, 'loadingList');
    try {
      const records = await list(projectId, start);
      if (current !== revision || !isOwner()) return;
      const available = records.filter(item => clientReceiptImageMime(item.storage_path, projectId));
      available.forEach((item, index) => show(item, index, current, projectId));
      loaded = true;
      if (available.length) ui.clear(status); else ui.text(status, 'empty');
    } catch {
      if (current === revision && isOwner()) ui.text(status, 'unavailable');
    } finally { if (current === revision) loading = false; }
  });

  return { setContext };
}
