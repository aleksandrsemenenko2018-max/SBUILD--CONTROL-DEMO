import { createClientReportIdentityAdapter } from './client-report-identity.js';

import { mountClientReportExpenseEvidence } from './client-report-expense-evidence.js';

const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const date = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
export function normalizeReportIdentityContext(row, scope) {
  const unavailable = { status: 'unavailable' };
  if (row?.projectId !== scope.projectId || row.start !== scope.start || row.end !== scope.end) return unavailable;
  if (row.status === 'cancelled') return { status: 'cancelled' };
  if (row.status === 'issued' && uuid(row.reportId)) {
    const prior = row.predecessor;
    let predecessor = unavailable;
    if (prior?.status === 'confirmed-none' && prior.reportId === null) predecessor = { status: prior.status };
    if (prior?.status === 'confirmed-reference' && uuid(prior.reportId) && prior.reportId !== row.reportId)
      predecessor = { status: prior.status, reportId: prior.reportId };
    return { status: 'issued', reportId: row.reportId, predecessor };
  }
  if (row.status !== 'not-issued' || !Array.isArray(row.candidates)) return unavailable;
  const ids = new Set();
  const candidates = [];
  for (const item of row.candidates) {
    if (!uuid(item?.reportId) || ids.has(item.reportId) || !date(item.start) || !date(item.end)
      || item.start > item.end || typeof item.issuedAt !== 'string' || !Number.isFinite(Date.parse(item.issuedAt)))
      return unavailable;
    ids.add(item.reportId);
    candidates.push({ reportId: item.reportId, start: item.start, end: item.end, issuedAt: item.issuedAt });
  }
  return { status: 'not-issued', candidates };
}

export function mountClientReportIdentity({ sb, sibling, getScope, createOperationId = () => crypto.randomUUID() }) {
  const adapter = createClientReportIdentityAdapter(sb);
  const make = (tag, text = '') => {
    const element = sibling.ownerDocument.createElement(tag);
    element.textContent = text;
    return element;
  };
  const panel = make('details'), status = make('p'), form = make('form');
  const select = make('select'), label = make('label','Попередній виданий звіт');
  const submit = make('button','Видати та зафіксувати вибір');
  const refresh = make('button','Перевірити стан');
  status.setAttribute('role','status');
  refresh.type = 'button'; submit.type = 'submit';
  label.append(select); form.append(label,submit);
  panel.append(make('summary','Ідентифікатор виданого звіту'),status,refresh,form);
  sibling.after(panel);
  const expenseEvidence=mountClientReportExpenseEvidence({sb,host:panel,getScope});
  let epoch = 0, context = null;
  const pending = new Map(), inFlight = new Set();
  const scopeKey = scope => scope && [scope.actor,scope.projectId,scope.start,scope.end].join('|');
  const live = (scope, stamp) => stamp === epoch && panel.open && scopeKey(scope) === scopeKey(getScope());
  const clear = () => { expenseEvidence.reset(); ++epoch; context = null; form.hidden = true; submit.disabled = true; select.replaceChildren(); };
  const reset = () => { clear(); panel.open = false; panel.hidden = true; status.textContent = ''; };
  const show = () => { panel.hidden = !getScope(); };

  function paintChoice(scope, data) {
    const retry = pending.get(scopeKey(scope));
    const add = (value, text) => {
      const option = make('option',text); option.value = value; select.append(option);
    };
    select.replaceChildren();
    add('','Оберіть явно');
    add('none','Попереднього звіту немає');
    for (const item of data.candidates)
      add(item.reportId,item.start + ' – ' + item.end + ' · ' + item.reportId);
    const stored = retry?.selection.reportId ?? (retry ? 'none' : '');
    // The original frozen mutation can be retried even if a later read no longer lists its candidate.
    if (retry && stored !== 'none' && !data.candidates.some(item=>item.reportId === stored))
      add(stored,stored);
    select.value = stored;
    select.disabled = Boolean(retry);
    submit.disabled = !retry || inFlight.has(scopeKey(scope));
    form.hidden = false;
    status.textContent = retry ? 'Запис не підтверджено. Можна повторити той самий запит.' :
      'Вибір стане незмінним. Суми звіту не перераховуються.';
  }

  async function load(expectedId) {
    const scope = getScope();
    clear();
    const stamp = epoch;
    if (!scope || !panel.open) return;
    status.textContent = 'Завантаження…';
    let result = { status:'unavailable' };
    try {
      const {data,error} = await sb.rpc('sbuild_client_report_identity_context',
        {p_project_id:scope.projectId,p_start:scope.start,p_end:scope.end},{get:true});
      if (!error) result = normalizeReportIdentityContext(data,scope);
    } catch {}
    if (!live(scope,stamp)) return;
    if (expectedId && (result.status !== 'issued' || result.reportId !== expectedId)) {
      status.textContent = 'Видання ще не підтверджено. Перевірте стан.';
      return;
    }
    context = result;
    if (result.status === 'not-issued') return paintChoice(scope,result);
    if (result.status === 'issued' || result.status === 'cancelled') pending.delete(scopeKey(scope));
    if (result.status === 'issued') {
      expenseEvidence.show({...scope,reportId:result.reportId});
      const prior = result.predecessor;
      status.textContent = 'Видано: ' + result.reportId + '. ' +
        (prior.status === 'confirmed-none' ? 'Підтверджено відсутність попереднього звіту.' :
        prior.status === 'confirmed-reference' ? 'Попередній: ' + prior.reportId : 'Попередній звіт недоступний.');
    } else status.textContent = result.status === 'cancelled' ? 'Ідентифікатор виданого звіту скасовано.' :
      'Підтверджені дані про видання недоступні.';
  }
  select.addEventListener('change',()=>{ submit.disabled = !select.value; });
  refresh.addEventListener('click',()=>load());
  panel.addEventListener('toggle',()=>{ if (!panel.open) clear(); else load(); });
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const scope = getScope(), key = scopeKey(scope), stamp = epoch;
    if (!scope || !live(scope,stamp) || context?.status !== 'not-issued' || submit.disabled || inFlight.has(key)) return;
    let request = pending.get(key);
    if (!request) {
      const val = select.value;
      if (val !== 'none' && !context.candidates.some(item=>item.reportId === val)) return;
      request = { projectId:scope.projectId,start:scope.start,end:scope.end,operationId:createOperationId(),
        selection:val === 'none' ? {kind:'confirmed-none',reportId:null} : {kind:'explicit-reference',reportId:val} };
      pending.set(key,request);
    }
    inFlight.add(key);
    submit.disabled = true; select.disabled = true;
    status.textContent = 'Очікуємо підтвердження…';
    try {
      const id = await adapter.issue(request);
      inFlight.delete(key);
      if (live(scope,stamp)) await load(id);
    } catch (error) {
      inFlight.delete(key);
      // Definitive server refusals are safe to reload; ambiguous transport failures preserve the exact request.
      if (['23514','23505','42501'].includes(error?.code)) {
        pending.delete(key);
        if (live(scope,stamp)) await load();
      } else if (live(scope,stamp)) {
        paintChoice(scope,context);
      }
    }
  });
  reset();
  return { show, reset };
}
