import { httpsUrl, isStorageObjectPath } from './upload-safety.js';
import { localizedUi } from './app-language.js';

const extensionMime = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf',
};

export function privateReceiptMime(path, projectId) {
  if (!projectId || !isStorageObjectPath(path) || !path.startsWith(projectId + '/')) return null;
  const extension = path.split('.').at(-1).toLowerCase();
  return Object.hasOwn(extensionMime, extension) ? extensionMime[extension] : null;
}

const knownExpenseTotal = total => (typeof total === 'number' ||
  (typeof total === 'string' && /^-?\d+(?:\.\d+)?$/.test(total))) && Number.isFinite(Number(total));

export async function ownerExpenseSummary(supabase, projectId, includeItems = true) {
  const { data, error } = await supabase.rpc(
    'sbuild_owner_expense_summary', { p_project_id: projectId, p_include_items: includeItems }, { get: true },
  );
  if (error?.code !== 'PGRST202') {
    if (error) return { data, error };
    const total = data?.total_amount;
    return knownExpenseTotal(total) ? { data, error } : { data: null, error: new Error('Фактичні витрати не підтверджено.') };
  }

  const [expenses, total] = await Promise.all([
    includeItems ? supabase.from('sbuild_expenses').select('description,amount,incurred_on,receipt_path')
      .eq('project_id', projectId).order('incurred_on', { ascending: false }).limit(50) : { data: [] },
    supabase.from('sbuild_project_expense_totals').select('amount').eq('project_id', projectId).maybeSingle(),
  ]);
  const readError = expenses.error || total.error;
  if (readError) return { data: null, error: readError };
  const items = expenses.data;
  const knownEmptyTotal = total.data === null && Array.isArray(items) && !items.length;
  const validTotal = total.data && typeof total.data === 'object' && !Array.isArray(total.data) &&
    knownExpenseTotal(total.data.amount);
  if (!Array.isArray(items) || (!knownEmptyTotal && !validTotal)) {
    return { data: null, error: new Error('Фактичні витрати не підтверджено.') };
  }
  return { data: { items, total_amount: knownEmptyTotal ? 0 : total.data.amount }, error: null };
}

async function receiptFile(blob, path, mime) {
  if (!blob || blob.size < 1 || blob.size > 10 * 1024 * 1024 || blob.type !== mime) {
    throw new Error('Сховище повернуло непідтримуваний формат або розмір файлу.');
  }
  const bytes = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  const matches = (...signature) => signature.every((byte, index) => bytes[index] === byte);
  const valid = mime === 'application/pdf' ? matches(37, 80, 68, 70, 45)
    : mime === 'image/jpeg' ? matches(255, 216, 255)
    : mime === 'image/png' ? matches(137, 80, 78, 71, 13, 10, 26, 10)
    : matches(82, 73, 70, 70) && bytes[8] === 87 && bytes[9] === 69 && bytes[10] === 66 && bytes[11] === 80;
  if (!valid) throw new Error('Вміст файлу не відповідає формату чека.');
  return new File([blob], 'receipt.' + path.split('.').at(-1).toLowerCase(), { type: mime });
}

export function appendReceiptActions(item, { supabase, path, projectId, hasAccess }) {
  if (!hasAccess()) return;
  const ui = localizedUi(item.ownerDocument, 'privateReceipt');
  const external = httpsUrl(path);
  if (external) {
    const link = document.createElement('a');
    link.href = external;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    ui.text(link, 'external');
    item.append(link);
    return;
  }

  const mime = privateReceiptMime(path, projectId);
  if (!mime) {
    const message = document.createElement('span');
    ui.text(message, 'unavailable');
    item.append(message);
    return;
  }

  const details = document.createElement('details');
  const heading = document.createElement('summary');
  ui.text(heading, 'title');
  const hint = document.createElement('p');
  ui.text(hint, 'hint');
  const consent = document.createElement('input');
  consent.type = 'checkbox';
  const label = document.createElement('label');
  const caption = document.createElement('span');
  ui.text(caption, 'consent');
  label.append(consent, ' ', caption);
  const status = document.createElement('p');
  status.setAttribute('role', 'status');

  function button(key) {
    const element = document.createElement('button');
    element.type = 'button';
    ui.text(element, key);
    return element;
  }

  const prepare = button('prepare');
  const download = button('download');
  const share = button('share');
  prepare.disabled = true;
  download.hidden = true;
  share.hidden = true;
  details.append(heading, hint, label, prepare, status, download, share);
  item.append(details);

  let prepared = null;
  let revision = 0;
  function reset() {
    revision++;
    prepared = null;
    prepare.disabled = !consent.checked;
    download.hidden = true;
    share.hidden = true;
    ui.clear(status);
  }

  consent.addEventListener('change', reset);
  details.addEventListener('toggle', () => {
    if (details.open) return;
    consent.checked = false;
    reset();
  });
  const active = () => details.isConnected && details.open && consent.checked && hasAccess();

  prepare.addEventListener('click', async () => {
    if (!active() || prepare.disabled) return;
    const current = ++revision;
    prepare.disabled = true;
    ui.text(status, 'pending');
    try {
      const { data, error } = await supabase.storage.from('sbuild-receipts').download(path);
      if (error) throw error;
      const file = await receiptFile(data, path, mime);
      if (!active() || current !== revision) return;
      prepared = file;
      download.hidden = false;
      share.hidden = !navigator.canShare?.({ files: [file] });
      ui.text(status, 'ready');
    } catch {
      if (!active() || current !== revision) return;
      prepare.disabled = false;
      ui.text(status, 'prepareFailed');
    }
  });

  download.addEventListener('click', () => {
    if (!active() || !prepared) return;
    const href = URL.createObjectURL(prepared);
    const link = document.createElement('a');
    link.href = href;
    link.download = prepared.name;
    details.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  });
  share.addEventListener('click', async () => {
    if (!active() || !prepared || !navigator.share) return;
    try {
      await navigator.share({ files: [prepared] });
    } catch (error) {
      if (error.name !== 'AbortError' && active()) ui.text(status, 'shareFailed');
    }
  });
}
