import { parseLedgerAmount } from './project-finance-ledger.js';

const money = cents => {
  const value = BigInt(cents);
  const absolute = value < 0n ? -value : value;
  return (value < 0n ? '−' : '') + (absolute / 100n).toLocaleString('uk-UA') +
    ',' + String(absolute % 100n).padStart(2, '0') + ' грн';
};

export function mountConsumptionClientCharge(db, panel, getScope, refreshReport) {
  const form = panel.querySelector('form');
  const candidates = form.elements.source;
  const status = panel.querySelector('[data-consumption-charge-status]');
  const result = panel.querySelector('[data-consumption-margin]');
  const create = form.querySelector('button[type=submit]');
  const lookup = panel.querySelector('[data-consumption-candidates]');
  const margin = panel.querySelector('[data-consumption-margin-load]');
  let scopeVersion = 0;
  let candidateRequest = 0;
  let marginRequest = 0;
  let rows = [];
  let retry;
  let writing;

  function reset() {
    scopeVersion++;
    candidateRequest++;
    marginRequest++;
    rows = [];
    retry = undefined;
    writing = undefined;
    candidates.disabled = form.elements.price.disabled = form.elements.confirmed.disabled = false;
    form.reset();
    candidates.replaceChildren(new Option('Оберіть запис використання', ''));
    create.disabled = true;
    lookup.disabled = margin.disabled = false;
    status.textContent = '';
    result.textContent = '';
    panel.open = false;
  }

  const snapshot = () => {
    const scope = getScope();
    if (!scope || !panel.open) return;
    const version = scopeVersion;
    return { scope, valid: () => {
      const current = getScope();
      return panel.open && version === scopeVersion && scope.actor === current?.actor && scope.project === current.project
        && scope.start === current.start && scope.end === current.end;
    } };
  };

  async function loadCandidates(notice = '') {
    const context = snapshot();
    if (!context) return;
    const request = ++candidateRequest;
    rows = [];
    candidates.replaceChildren(new Option('Оберіть запис використання', ''));
    create.disabled = lookup.disabled = true;
    const current = () => request === candidateRequest && context.valid();
    status.textContent = 'Завантажуємо фактичне використання…';
    try {
      const { scope } = context;
      const { data, error } = await db.rpc('sbuild_consumption_charge_candidates', {
        p_project_id: scope.project, p_from: scope.start, p_to: scope.end,
      }, { get: true });
      if (!current()) return;
      if (error || !Array.isArray(data) || data.length > 100) throw error || new Error();
      rows = data;
      candidates.append(...rows.map((row, index) => new Option(
        [row.charge_date, row.zone_label, row.material, row.quantity + ' ' + row.unit].join(' · '), String(index),
      )));
      status.textContent = notice || (rows.length ? '' : 'Немає придатного використання за цей період.');
    } catch {
      if (current()) status.textContent = (notice ? notice + ' ' : '') + 'Не вдалося завантажити використання матеріалів.';
    } finally {
      if (current()) lookup.disabled = Boolean(writing);
    }
  }

  form.onsubmit = async event => {
    event.preventDefault();
    const context = snapshot();
    const source = candidates.value === '' ? null : rows[Number(candidates.value)];
    if (!context || !source || writing || create.disabled || !form.elements.confirmed.checked) return;
    const ticket = {};
    writing = ticket;
    let recorded = false;
    create.disabled = lookup.disabled = candidates.disabled = form.elements.price.disabled = form.elements.confirmed.disabled = true;
    try {
      const values = {
        p_project_id: context.scope.project, p_actor_id: source.actor_id, p_operation_id: source.operation_id,
        p_client_unit_price_cents: parseLedgerAmount(form.elements.price.value), p_confirm: true,
      };
      const key = JSON.stringify(values);
      if (retry?.key !== key) retry = { key, id: crypto.randomUUID() };
      const id = retry.id;
      const { data, error } = await db.rpc('sbuild_confirm_consumption_client_charge', { ...values, p_charge_id: id });
      if (!context.valid()) return;
      if (error || data !== id) throw error || new Error();
      recorded = true;
      retry = undefined;
      form.reset();
      await loadCandidates('Позицію з джерелом використання погоджено.');
      if (context.valid()) await refreshReport();
    } catch {
      if (context.valid()) status.textContent = recorded
        ? 'Позицію з джерелом використання погоджено. Не вдалося оновити звіт.'
        : 'Позицію не підтверджено. Перевірте ціну або повторіть той самий запис.';
    } finally {
      if (writing === ticket) {
        writing = undefined;
        if (context.valid()) {
          lookup.disabled = candidates.disabled = form.elements.price.disabled = form.elements.confirmed.disabled = false;
          create.disabled = candidates.value === '';
        }
      }
    }
  };

  candidates.onchange = () => { create.disabled = Boolean(writing) || candidates.value === ''; };
  lookup.onclick = () => { if (!writing) void loadCandidates(); };
  margin.onclick = async () => {
    const context = snapshot();
    if (!context) return;
    const request = ++marginRequest;
    const current = () => request === marginRequest && context.valid();
    margin.disabled = true;
    result.textContent = 'Звіряємо видані матеріали…';
    try {
      const { scope } = context;
      const { data, error } = await db.rpc('sbuild_published_consumption_margin', {
        p_project_id: scope.project, p_start: scope.start, p_end: scope.end,
      }, { get: true });
      if (!current()) return;
      if (error || !Array.isArray(data)) throw error || new Error();
      if (!data.length) {
        result.textContent = 'Немає виданих нарахувань із підтвердженим джерелом за цей період.';
        return;
      }
      let charged = 0n, cost = 0n;
      for (const row of data) {
        if (![row.charged_cents, row.cost_cents].every(value => typeof value === 'string' && /^\d{1,35}$/.test(value))
          || typeof row.margin_cents !== 'string' || !/^-?\d{1,35}$/.test(row.margin_cents)
          || BigInt(row.charged_cents) - BigInt(row.cost_cents) !== BigInt(row.margin_cents)) throw new Error();
        charged += BigInt(row.charged_cents);
        cost += BigInt(row.cost_cents);
      }
      result.textContent = 'Видано ' + money(charged) + ' · Собівартість ' + money(cost) + ' · Маржа ' + money(charged - cost);
    } catch {
      if (current()) result.textContent = 'Не вдалося звірити видані нарахування.';
    } finally {
      if (current()) margin.disabled = false;
    }
  };
  panel.ontoggle = () => { if (!panel.open) reset(); };
  return { reset };
}
