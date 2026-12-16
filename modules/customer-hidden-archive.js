export function customerHiddenPhotoBlob(value) {
  if (typeof value !== 'string' || value.length > 699052 ||
    !/^iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(value)) throw new Error('Некоректна копія фото.');
  return new Blob([Uint8Array.from(atob(value), character => character.charCodeAt(0))], { type: 'image/png' });
}

async function copyAsPng(blob, doc) {
  if (!blob?.size || blob.size > 15 * 1024 * 1024 || !['image/png', 'image/jpeg', 'image/webp'].includes(blob.type)) {
    throw new Error('Непідтримуване фото.');
  }
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = doc.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Попередній перегляд недоступний.');
    for (const limit of [1200, 850, 600, 420, 300]) {
      const scale = Math.min(1, limit / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const clean = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      if (clean?.size && clean.size <= 524288) return clean;
    }
    throw new Error('Копія фото завелика.');
  } finally {
    bitmap.close();
  }
}

function encodePng(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(new Error('Не вдалося підготувати копію.'));
    reader.readAsDataURL(blob);
  });
}

export function mountCustomerHiddenPhotoShare({ db, panel, getScope, download }) {
  const form = panel.querySelector('form');
  const picker = form.elements.customer;
  const preview = panel.querySelector('img');
  const status = panel.querySelector('[role=status]');
  const prepare = panel.querySelector('[data-preview-copy]');
  let revision = 0;
  let copy;
  let url;
  const key = scope => scope ? JSON.stringify([scope.actor, scope.photoId]) : '';
  const current = (scope, request) => revision === request && key(getScope()) === key(scope) && panel.open;

  function clear() {
    revision++;
    form.hidden = true;
    form.reset();
    picker.replaceChildren();
    status.textContent = '';
    preview.hidden = true;
    preview.removeAttribute('src');
    if (url) URL.revokeObjectURL(url);
    url = copy = undefined;
  }

  function fetchCandidates(photoId) {
    return db.rpc('sbuild_customer_hidden_work_candidates', { p_photo_id: photoId }, { get: true });
  }

  function renderCandidates(rows, selected) {
    picker.replaceChildren(...rows.map(row => new Option(
      row.name + (row.share_state === 'shared' ? ' · доступ відкрито'
        : row.share_state === 'revoked' ? ' · доступ відкликано' : ''), row.customer_id)));
    if (selected !== undefined) picker.value = selected;
    form.hidden = !picker.length;
  }

  panel.addEventListener('toggle', async () => {
    clear();
    const scope = getScope();
    const request = revision;
    if (!scope || !panel.open) return;
    try {
      const { data, error } = await fetchCandidates(scope.photoId);
      if (!current(scope, request)) return;
      if (error || !Array.isArray(data)) throw new Error();
      renderCandidates(data);
      if (!picker.length) status.textContent = 'На об’єкті немає активних замовників.';
    } catch {
      if (current(scope, request)) status.textContent = 'Параметри доступу недоступні.';
    }
  });

  prepare.onclick = async () => {
    const scope = getScope();
    const request = revision;
    if (!scope || !current(scope, request) || prepare.disabled) return;
    prepare.disabled = true;
    form.elements.confirm.checked = false;
    try {
      const cleaned = await copyAsPng(await download(scope.storagePath), panel.ownerDocument);
      if (!current(scope, request)) return;
      if (url) URL.revokeObjectURL(url);
      copy = cleaned;
      url = URL.createObjectURL(copy);
      preview.src = url;
      preview.hidden = false;
      status.textContent = 'Перевірте копію перед наданням доступу.';
    } catch (error) {
      if (current(scope, request)) status.textContent = error.message;
    } finally { prepare.disabled = false; }
  };

  form.onsubmit = async event => {
    event.preventDefault();
    const scope = getScope();
    const request = revision;
    const button = event.submitter;
    if (!scope || !current(scope, request) || !picker.value || picker.disabled || !button || button.disabled) return;
    const grant = button.value === 'grant';
    if (grant && (!copy || !form.elements.confirm.checked)) {
      status.textContent = 'Підготуйте й погодьте копію фото.';
      return;
    }
    const customer = picker.value;
    picker.disabled = button.disabled = true;
    try {
      const args = { p_photo_id: scope.photoId, p_customer_id: customer };
      if (grant) args.p_image_base64 = await encodePng(copy);
      if (!current(scope, request)) return;
      const { error } = await db.rpc(grant ? 'sbuild_grant_customer_hidden_work_photo' : 'sbuild_revoke_customer_hidden_work_photo', args);
      if (!current(scope, request)) return;
      if (error) throw new Error();
      form.elements.confirm.checked = false;
      const verification = await fetchCandidates(scope.photoId);
      if (!current(scope, request)) return;
      if (verification.error || !Array.isArray(verification.data)) throw new Error();
      renderCandidates(verification.data, customer);
      const state = verification.data.find(row => row.customer_id === customer)?.share_state;
      if (state !== (grant ? 'shared' : 'revoked')) throw new Error();
      status.textContent = grant ? 'Доступ до копії надано.' : 'Доступ відкликано.';
    } catch {
      if (current(scope, request)) status.textContent = 'Зміну доступу не підтверджено.';
    } finally { picker.disabled = button.disabled = false; }
  };

  return {
    reset() { panel.open = false; panel.hidden = true; clear(); },
    sync() { panel.hidden = !getScope(); }
  };
}
