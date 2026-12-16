export function mountProjectSupplierDirectory(db, panel, getScope) {
  const form = panel.querySelector('form');
  const save = form.querySelector('button[type=submit]');
  const result = panel.querySelector('ul');
  const status = panel.querySelector('[role=status]');
  const resetButton = panel.querySelector('[data-supplier-new]');
  let scope;
  let request = 0;
  let currentSupplier;
  let retry;
  let write;
  let needsFreshVersion = false;
  const conflictNotice = 'Запис змінився. Введені значення збережено у формі. Перед записом відкрийте актуальну картку.';

  function resetForm() {
    form.reset();
    currentSupplier = undefined;
    retry = undefined;
    needsFreshVersion = false;
  }

  function clear() {
    request++;
    scope = undefined;
    write = undefined;
    resetForm();
    result.replaceChildren();
    status.textContent = '';
    form.hidden = true;
    panel.open = false;
    panel.hidden = true;
    save.disabled = false;
  }

  function sync() {
    const next = getScope();
    if (next?.actor !== scope?.actor || next?.project !== scope?.project) clear();
    scope = next;
    panel.hidden = !scope;
  }

  function live(ticket) {
    const current = getScope();
    return request === ticket && panel.open && scope?.actor === current?.actor && scope?.project === current?.project;
  }

  async function load(notice = '') {
    sync();
    if (!scope || !panel.open) return;
    const ticket = ++request;
    result.replaceChildren();
    form.hidden = true;
    status.textContent = 'Завантажуємо постачальників…';
    try {
      const { data, error } = await db.rpc('sbuild_project_supplier_directory', { p_project_id: scope.project }, { get: true });
      if (!live(ticket)) return;
      if (error || !Array.isArray(data)) throw error || new Error();
      for (const item of data) {
        const row = result.ownerDocument.createElement('li');
        const name = result.ownerDocument.createElement('span');
        name.textContent = item.name + (item.archived ? ' · В архіві' : '');
        const button = result.ownerDocument.createElement('button');
        button.type = 'button';
        button.textContent = 'Редагувати постачальника';
        button.onclick = () => {
          if (!live(ticket) || write) return;
          currentSupplier = item;
          retry = undefined;
          if (needsFreshVersion) status.textContent = '';
          needsFreshVersion = false;
          save.disabled = false;
          form.elements.name.value = item.name;
          form.elements.archived.checked = item.archived;
          form.elements.name.focus();
        };
        row.append(name, ' ', button);
        result.append(row);
      }
      form.hidden = false;
      status.textContent = notice || (needsFreshVersion ? conflictNotice : data.length ? '' : 'Постачальників для цього об’єкта ще немає.');
    } catch {
      if (live(ticket)) {
        if (needsFreshVersion) form.hidden = false;
        status.textContent = (needsFreshVersion ? conflictNotice + ' ' : '') +
          'Не вдалося завантажити довідник. Закрийте й відкрийте його для повтору.';
      }
    }
  }

  form.onsubmit = async event => {
    event.preventDefault();
    const ticket = request;
    if (!scope || !live(ticket) || write || needsFreshVersion || !form.elements.name.value.trim()) return;
    const fields = { p_project_id: scope.project, p_expected_revision: currentSupplier?.revision ?? 0,
      p_name: form.elements.name.value.trim(), p_archived: form.elements.archived.checked };
    const key = JSON.stringify([currentSupplier?.supplier_id, fields]);
    if (retry?.key !== key) retry = { key, supplier: currentSupplier?.supplier_id ?? crypto.randomUUID(), id: crypto.randomUUID() };
    const operation = {};
    write = operation;
    save.disabled = true;
    status.textContent = 'Зберігаємо постачальника…';
    try {
      const { data, error } = await db.rpc('sbuild_save_project_supplier', {
        ...fields, p_supplier_id: retry.supplier, p_operation_id: retry.id,
      });
      if (!live(ticket)) return;
      if (error?.code === '40001') {
        retry = undefined;
        needsFreshVersion = true;
        await load(conflictNotice);
        return;
      }
      if (error || !Number.isSafeInteger(data) || data < 1) throw error || new Error();
      resetForm();
      await load('Запис постачальника збережено.');
    } catch {
      if (live(ticket)) status.textContent = 'Не вдалося підтвердити запис. Повторіть із тими самими значеннями.';
    } finally {
      if (write === operation) {
        write = undefined;
        save.disabled = needsFreshVersion;
      }
    }
  };
  resetButton.onclick = () => {
    if (write) return;
    if (needsFreshVersion) status.textContent = '';
    resetForm();
    save.disabled = false;
  };
  panel.ontoggle = () => {
    if (panel.open) void load();
    else {
      request++;
      write = undefined;
      save.disabled = needsFreshVersion;
      result.replaceChildren();
    }
  };
  return { sync, reset: clear };
}
