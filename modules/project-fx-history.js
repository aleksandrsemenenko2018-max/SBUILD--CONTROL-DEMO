import {getAppLanguage,translateAppText} from './app-language.js';

const currencies = new Set(['USD', 'EUR', 'PLN']);
const pageSize = 30;
const decimalRate = /^\d{1,7}(?:\.\d{1,8})?$/;
const effectiveDate = /^\d{4}-\d{2}-\d{2}$/;

export function mountProjectFxHistory(db, panel) {
  const language=getAppLanguage(panel.ownerDocument);
  const label=(node,key,parameters)=>language?language.setText(node,'currencyUi.'+key,parameters):
    (node.textContent=translateAppText('uk','currencyUi.'+key,parameters));
  const clear=node=>language?language.setPlainText(node,''):(node.textContent='');
  const scroll=panel.querySelector('[data-fx-scroll]');
  scroll?.addEventListener('keydown',event=>{
    if(event.target!==scroll||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||scroll.scrollWidth<=scroll.clientWidth)return;
    if(event.key!=='ArrowLeft'&&event.key!=='ArrowRight')return;
    event.preventDefault();
    scroll.scrollLeft+=(event.key==='ArrowRight'?1:-1)*40;
  });
  const form = panel.querySelector('form');
  const save = form.querySelector('button[type=submit]');
  const load = form.querySelector('[data-fx-load]');
  const next = panel.querySelector('[data-fx-next]');
  const status = panel.querySelector('[role=status]');
  const results = panel.querySelector('tbody');
  let actor;
  let project;
  let ticket = 0;
  let revision;
  let before;
  let pending;

  const context = () => ({
    projectId: project, currency: form.elements.currency.value, date: form.elements.date.value,
  });
  function clearResults() {
    ticket++;
    revision = undefined;
    before = undefined;
    results.replaceChildren();
    clear(status);
    save.disabled = true;
    load.disabled = false;
    next.removeAttribute('aria-disabled');
    next.hidden = true;
  }

  async function history(append = false, notice = '') {
    if (append && (next.hidden || next.getAttribute('aria-disabled') === 'true')) return;
    if (!append) clearResults();
    const scope = context();
    if (!actor || !scope.projectId || !panel.open || !currencies.has(scope.currency) || !effectiveDate.test(scope.date)) {
      label(status,'choose');
      return;
    }
    const request = ++ticket;
    const active = () => request === ticket && panel.open;
    label(status,'loading');
    load.disabled = true;
    if (append && panel.ownerDocument.activeElement === next) next.setAttribute('aria-disabled', 'true');
    else next.hidden = true;
    try {
      const { data, error } = await db.rpc('sbuild_project_fx_quote_history', {
        p_project_id: scope.projectId,
        p_currency: scope.currency,
        p_effective_on: scope.date,
        p_limit: pageSize,
        ...(append ? { p_before_revision: before } : {}),
      }, { get: true });
      if (!active()) return;
      if (error || !Array.isArray(data) || data.length > pageSize || data.some(row =>
        row.project_id !== scope.projectId || row.currency !== scope.currency || row.quote_currency !== 'UAH'
          || row.effective_on !== scope.date || !Number.isSafeInteger(row.revision) || row.revision < 1
          || typeof row.uah_per_unit !== 'string' || !decimalRate.test(row.uah_per_unit))) throw error || new Error();
      if (!append) revision = data[0]?.revision ?? 0;
      before = data.at(-1)?.revision;
      for (const row of data) {
        const line = results.insertRow();
        for (const value of [row.effective_on, row.revision, row.uah_per_unit.replace('.', ','), row.source_label]) {
          line.insertCell().textContent = value;
        }
      }
      notice?label(status,notice):results.rows.length?clear(status):label(status,'empty');
      const exhausted = data.length !== pageSize;
      if (append && exhausted && panel.ownerDocument.activeElement === next) (scroll ?? load).focus();
      next.hidden = exhausted;
      save.disabled = false;
    } catch {
      if (!active()) return;
      const restoreLoad = append && panel.ownerDocument.activeElement === next;
      clearResults();
      if (restoreLoad) load.focus();
      label(status,'error');
    } finally {
      if (active()) {
        next.removeAttribute('aria-disabled');
        load.disabled = false;
      }
    }
  }

  form.onsubmit = async event => {
    event.preventDefault();
    if (!actor || !panel.open || save.disabled || revision === undefined) return;
    const scope = context();
    const rate = form.elements.rate.value.trim().replace(',', '.');
    const source = form.elements.source.value.trim();
    if (!decimalRate.test(rate) || Number(rate) <= 0 || Number(rate) > 1000000 || !source || /[@\p{Cc}]/u.test(source)) {
      label(status,'invalidRate');
      return;
    }
    const values = { p_project_id: scope.projectId, p_currency: scope.currency, p_effective_on: scope.date,
      p_expected_revision: revision, p_uah_per_unit: rate, p_source_label: source };
    const key = JSON.stringify(values);
    if (pending?.key !== key) pending = { key, id: crypto.randomUUID() };
    const request = ++ticket;
    const active = () => request === ticket && panel.open;
    save.disabled = load.disabled = true;
    next.hidden = true;
    label(status,'saving');
    try {
      const { data, error } = await db.rpc('sbuild_record_project_fx_quote', {
        ...values, p_operation_id: pending.id,
      });
      if (!active()) return;
      if (error?.code === '40001') {
        pending = undefined;
        await history(false,'conflict');
        return;
      }
      if (error || !Number.isSafeInteger(data) || data < 1) throw error || new Error();
      pending = undefined;
      form.elements.rate.value = '';
      form.elements.source.value = '';
      await history(false,'saved');
    } catch {
      if (!active()) return;
      label(status,'notSaved');
      save.disabled = load.disabled = false;
    }
  };

  form.elements.currency.onchange = clearResults;
  form.elements.date.oninput = clearResults;
  load.onclick = () => void history();
  next.onclick = () => void history(true);
  panel.ontoggle = () => { if (!panel.open) clearResults(); };

  return {
    setScope(nextActor, nextProject) {
      if (actor === nextActor && project === nextProject) return;
      actor = nextActor;
      project = nextProject;
      pending = undefined;
      form.reset();
      panel.open = false;
      panel.hidden = !actor || !project;
      clearResults();
    },
  };
}
