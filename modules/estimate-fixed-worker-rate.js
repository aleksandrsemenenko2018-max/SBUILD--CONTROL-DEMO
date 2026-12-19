export function mountEstimateFixedWorkerRate(db, host, getContext, onApply) {
  const doc = host.ownerDocument;
  function make(tag, text = '') {
    const node = doc.createElement(tag);
    node.textContent = text;
    return node;
  }
  const panel = make('details');
  const status = make('p');
  status.setAttribute('role', 'status');
  const content = make('div');
  panel.append(make('summary', 'Фіксована розцінка працівнику'), status, content);
  panel.hidden = true;
  host.append(panel);
  let generation = 0;
  let retry;
  let submitting = false;

  function reset() {
    generation++;
    retry = undefined;
    panel.hidden = true;
    panel.open = false;
    content.replaceChildren();
  }
  function sync() {
    const state = getContext();
    panel.hidden = !state?.item;
    if (panel.open) void load();
  }

  async function load(message = '') {
    const scope = getContext();
    const generationAtLoad = ++generation;
    if (!panel.open || !scope?.item) return;
    const current = () => {
      const now = getContext();
      return generation === generationAtLoad && panel.open && now?.actor === scope.actor && now?.role === scope.role &&
        now?.project === scope.project && now?.item === scope.item;
    };
    const keys = { p_project_id: scope.project, p_estimate_item_id: scope.item };
    status.textContent = 'Завантажуємо розцінку…';
    content.replaceChildren();
    try {
      const { data, error } = await db.rpc('sbuild_get_estimate_fixed_worker_rate', keys, { get: true });
      if (!current()) return;
      if (error) throw error;
      if (data !== null && typeof data !== 'number' &&
          !(typeof data === 'string' && /^\d+(?:\.\d+)?$/.test(data))) throw new Error();
      const rate = data === null ? null : Number(data);
      if (rate !== null && (!Number.isFinite(rate) || rate < 0)) throw new Error();
      status.textContent = message;
      content.append(make('p', rate === null ? 'Для позиції немає фіксованої розцінки.'
        : 'Чинна розцінка: ' + new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 2 }).format(rate) + ' грн за одиницю.'));
      if (rate !== null) {
        const apply = make('button', 'Використати розцінку у звіті');
        apply.type = 'button';
        apply.onclick = () => { if (current()) onApply(rate); };
        content.append(apply);
      }
      if (scope.role !== 'owner' || rate !== null) return;
      const amount = make('input');
      Object.assign(amount, { type: 'number', min: '0', step: '0.01', value: rate ?? '' });
      const reason = make('input');
      reason.maxLength = 500;
      const amountLabel = make('label', 'Розцінка за одиницю, грн');
      const reasonLabel = make('label', 'Підстава розцінки');
      amountLabel.append(amount);
      reasonLabel.append(reason);
      const save = make('button', 'Зберегти фіксовану розцінку');
      save.type = 'button';
      save.onclick = async () => {
        if (!current() || submitting) return;
        const invalid = !Number.isFinite(amount.valueAsNumber) || !amount.checkValidity() ? amount :
          !reason.value.trim() ? reason : null;
        if (invalid) {
          status.textContent = 'Вкажіть припустиму розцінку та її підставу.';
          invalid.focus();
          return;
        }
        const values = { ...keys, p_worker_rate: amount.valueAsNumber, p_reason: reason.value.trim() };
        const key = JSON.stringify(values);
        if (retry?.key !== key) retry = { key, id: crypto.randomUUID() };
        const id = retry.id;
        submitting = true;
        save.disabled = true;
        try {
          const result = await db.rpc('sbuild_set_estimate_fixed_worker_rate', { ...values, p_operation_id: id });
          if (!current()) return;
          if (result.error || result.data !== id) throw result.error || new Error();
          retry = undefined;
          await load('Розцінку збережено.');
        } catch {
          if (current()) status.textContent = 'Не вдалося зберегти розцінку. Перевірте, чи позицію затверджено.';
        } finally {
          submitting = false;
          save.disabled = false;
        }
      };
      content.append(amountLabel, reasonLabel, save);
    } catch {
      if (current()) status.textContent = 'Не вдалося завантажити розцінку для цієї позиції.';
    }
  }

  panel.ontoggle = () => { if (panel.open) void load(); else generation++; };
  return { reset, sync };
}
