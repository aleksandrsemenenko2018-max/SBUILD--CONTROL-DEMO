import { httpsUrl, isStorageObjectPath } from './upload-safety.js';

const extensionMime = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf',
};

export function privateReceiptMime(path, projectId) {
  if (!projectId || !isStorageObjectPath(path) || !path.startsWith(projectId + '/')) return null;
  const extension = path.split('.').at(-1).toLowerCase();
  return Object.hasOwn(extensionMime, extension) ? extensionMime[extension] : null;
}

export async function ownerExpenseSummary(supabase, projectId, includeItems = true) {
  const { data, error } = await supabase.rpc(
    'sbuild_owner_expense_summary', { p_project_id: projectId, p_include_items: includeItems }, { get: true },
  );
  if (error?.code !== 'PGRST202') {
    if (error) return { data, error };
    const total = data?.total_amount;
    const valid = (typeof total === 'number' || (typeof total === 'string' && /^-?\d+(?:\.\d+)?$/.test(total))) &&
      Number.isFinite(Number(total));
    return valid ? { data, error } : { data: null, error: new Error('Фактичні витрати не підтверджено.') };
  }

  const [expenses, total] = await Promise.all([
    includeItems ? supabase.from('sbuild_expenses').select('description,amount,incurred_on,receipt_path')
      .eq('project_id', projectId).order('incurred_on', { ascending: false }).limit(50) : { data: [] },
    supabase.from('sbuild_project_expense_totals').select('amount').eq('project_id', projectId).maybeSingle(),
  ]);
  return {
    data: { items: expenses.data ?? [], total_amount: total.data?.amount ?? 0 },
    error: expenses.error || total.error,
  };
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
  const external = httpsUrl(path);
  if (external) {
    const link = document.createElement('a');
    link.href = external;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = 'Зовнішнє посилання на чек';
    item.append(link);
    return;
  }

  const mime = privateReceiptMime(path, projectId);
  if (!mime) {
    item.append(' · Файл чека недоступний');
    return;
  }

  const details = document.createElement('details');
  const heading = document.createElement('summary');
  heading.textContent = 'Чек';
  const hint = document.createElement('p');
  hint.textContent = 'Копія може містити персональні дані. Перевірте, кому передаєте файл.';
  const consent = document.createElement('input');
  consent.type = 'checkbox';
  const label = document.createElement('label');
  label.append(consent, ' Підтверджую підготовку копії');
  const status = document.createElement('p');
  status.setAttribute('role', 'status');

  function button(text) {
    const element = document.createElement('button');
    element.type = 'button';
    element.textContent = text;
    return element;
  }

  const prepare = button('Підготувати копію');
  const download = button('Завантажити копію');
  const share = button('Поділитися копією');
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
    status.textContent = '';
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
    status.textContent = 'Готуємо копію…';
    try {
      const { data, error } = await supabase.storage.from('sbuild-receipts').download(path);
      if (error) throw error;
      const file = await receiptFile(data, path, mime);
      if (!active() || current !== revision) return;
      prepared = file;
      download.hidden = false;
      share.hidden = !navigator.canShare?.({ files: [file] });
      status.textContent = 'Копію підготовлено.';
    } catch {
      if (!active() || current !== revision) return;
      prepare.disabled = false;
      status.textContent = 'Не вдалося підготувати копію. Спробуйте ще раз.';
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
      if (error.name !== 'AbortError' && active()) status.textContent = 'Не вдалося поділитися копією.';
    }
  });
}
