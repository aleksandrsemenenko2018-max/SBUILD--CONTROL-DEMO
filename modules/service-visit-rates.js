import { parseMoney } from './multicurrency.js';
import { getAppLanguage, localizedUi } from './app-language.js';

const currencies = ['UAH', 'USD', 'EUR', 'PLN'];
const maxMinor = 100000000000000n;

function minorUnits(value, currency, optional = false) {
  if (optional && !value.trim()) return null;
  if (!currencies.includes(currency) || value.length > 20) throw new Error('Вкажіть підтримувану валюту й точну суму.');
  const { minor } = parseMoney(value, currency);
  if (minor < 0n || minor > maxMinor) throw new Error('Сума поза допустимим діапазоном.');
  return minor.toString();
}

function amountText(value, currency) {
  const minor = BigInt(value);
  return (minor / 100n).toLocaleString('uk-UA') + ',' + String(minor % 100n).padStart(2, '0') + ' ' + currency;
}

function rateText(row, translate) {
  return translate('serviceVisitRates.rateWorkerAmount', {quantity:amountText(row.worker_minor, row.currency)}) +
    ' · ' + translate('serviceVisitRates.rateClientAmount', {quantity:amountText(row.client_minor, row.currency)});
}

export function mountServiceVisitRates({ sb, panel, getDefaultCurrency }) {
  panel.innerHTML = `
    <summary data-i18n="serviceVisitRates.section">Тарифи та кошториси виїздів</summary>
    <form data-service-rate-form>
      <fieldset>
        <legend data-i18n="serviceVisitRates.newRate">Нова версія тарифу</legend>
        <label><span data-i18n="serviceVisitRates.currency">Валюта тарифу</span> <select name="currency" required></select></label>
        <label><span data-i18n="serviceVisitRates.worker">Сума працівнику</span> <input name="worker" inputmode="decimal" maxlength="20" required></label>
        <label><span data-i18n="serviceVisitRates.client">Сума клієнту</span> <input name="client" inputmode="decimal" maxlength="20" required></label>
        <p data-service-uah-guide hidden>Стартові орієнтири за виїзд: працівник 250–300 грн, клієнт 400–500 грн. Це не ліміти або автоматичні нарахування; вкажіть власні суми.</p>
        <button type="submit" data-i18n="serviceVisitRates.saveRate">Зберегти версію тарифу</button>
      </fieldset>
    </form>
    <label><span data-i18n="serviceVisitRates.visit">Виїзд для кошторису</span> <select name="visit"></select></label>
    <form data-service-quote-form hidden>
      <fieldset>
        <legend data-i18n="serviceVisitRates.newQuote">Нова версія кошторису</legend>
        <label><span data-i18n="serviceVisitRates.rate">Версія тарифу</span> <select name="rate" required></select></label>
        <label><span data-i18n="serviceVisitRates.workerOverride">Індивідуальна сума працівнику</span> <input name="worker" inputmode="decimal" maxlength="20"></label>
        <label><span data-i18n="serviceVisitRates.clientOverride">Індивідуальна сума клієнту</span> <input name="client" inputmode="decimal" maxlength="20"></label>
        <label><span data-i18n="serviceVisitRates.reason">Причина коригування</span> <input name="note" maxlength="500"></label>
        <button type="submit" data-i18n="serviceVisitRates.saveQuote">Зберегти кошторис виїзду</button>
      </fieldset>
    </form>
    <ul data-service-quotes></ul>
    <div data-service-recognition></div>
    <p role="status"></p>`;
  const language = getAppLanguage(panel.ownerDocument);
  const optionLabel = (key, fallback) => {
    const option = new Option(fallback, '');
    language?.setText(option, key);
    return option;
  };
  language?.render();
  const rateForm = panel.querySelector('[data-service-rate-form]');
  const guide = panel.querySelector('[data-service-uah-guide]');
  getAppLanguage(panel.ownerDocument)?.setText(guide, 'serviceVisitRates.uahGuide');
  const updateGuide = () => { guide.hidden = rateForm.elements.currency.value !== 'UAH'; };
  rateForm.elements.currency.addEventListener('change', updateGuide);
  const quoteForm = panel.querySelector('[data-service-quote-form]');
  const visitSelect = panel.querySelector('[name="visit"]');
  const history = panel.querySelector('[data-service-quotes]');
  const recognition = panel.querySelector('[data-service-recognition]');
  const status = panel.querySelector('[role="status"]');
  const ui = localizedUi(panel.ownerDocument, 'serviceVisitRates');
  const rates = new Map();
  const visits = new Map();
  const pending = new Map();
  const accepting = new Map();
  const acceptanceKey = (context, visitId, quoteId) => JSON.stringify([context.actor, context.projectId, visitId, quoteId]);
  let scope = null;
  let pendingActor = null;
  let generation = 0;
  let quoteGeneration = 0;
  rateForm.elements.currency.replaceChildren(optionLabel('serviceVisitRates.chooseCurrency', 'Оберіть валюту'),
    ...currencies.map(currency => new Option(currency, currency)));

  function clearQuotes() {
    quoteGeneration++;
    history.replaceChildren();
    recognition.replaceChildren();
    quoteForm.hidden = true;
  }

  function clear() {
    generation++;
    clearQuotes();
    rates.clear();
    visits.clear();
    visitSelect.replaceChildren();
    quoteForm.elements.rate.replaceChildren();
    rateForm.querySelector('fieldset').disabled = true;
    updateGuide();
    ui.clear(status);
  }

  async function loadRecognition(selection, acceptedId, version) {
    if (selection.status !== 'completed' || !acceptedId) return;
    const message = document.createElement('p');
    try {
      const { data, error } = await sb.from('sbuild_service_visit_recognition')
        .select('quote_id,currency,worker_minor,client_minor').eq('visit_id', selection.id);
      if (version !== quoteGeneration) return;
      if (error || !Array.isArray(data) || data.length > 1 ||
          (data.length && data[0]?.quote_id !== acceptedId)) throw Error('Recognition source unavailable');
      const source = data[0];
      if (source) {
        ui.text(message, 'recognitionReady', tr => ({description:rateText(source,tr)}));
        recognition.append(message);
        return;
      }
      const prepare = document.createElement('button');
      prepare.type = 'button';
      ui.text(prepare, 'prepareRecognition');
      prepare.onclick = () => void submit(prepare, 'sbuild_prepare_service_visit_recognition', {
        p_visit_id: selection.id
      }, null, 'recognitionSaved', selection.id);
      recognition.append(prepare);
    } catch {
      if (version !== quoteGeneration) return;
      ui.text(message, 'recognitionUnavailable');
      recognition.append(message);
    }
  }

  async function loadQuotes() {
    clearQuotes();
    const selection = visits.get(visitSelect.value);
    if (!scope || !selection) {
      ui.clear(status);
      return;
    }
    const version = quoteGeneration;
    ui.text(status,'quoteHistoryLoading');
    try {
      const [quotes, accepted] = await Promise.all([
        sb.from('sbuild_service_visit_quotes')
          .select('id,currency,worker_minor,client_minor,note,revision').eq('visit_id', selection.id)
          .order('revision', { ascending: false }),
        sb.from('sbuild_service_visit_quote_acceptances').select('quote_id').eq('visit_id', selection.id)
      ]);
      if (version !== quoteGeneration) return;
      if (quotes.error || accepted.error || !Array.isArray(quotes.data) || !Array.isArray(accepted.data) ||
          accepted.data.length > 1 || (accepted.data.length &&
            (!accepted.data[0]?.quote_id || !quotes.data.some(quote => quote.id === accepted.data[0].quote_id)))) {
        throw Error('Quote history unavailable');
      }
      const acceptedId = accepted.data[0]?.quote_id;
      const editable = !acceptedId && selection.status === 'scheduled';
      quoteForm.hidden = !editable;
      for (const [index, quote] of (quotes.data ?? []).entries()) {
        const row = document.createElement('li');
        const description = document.createElement('span');
        ui.text(description, 'quoteDescription', tr => ({description:[tr('serviceVisitRates.rateVersionLabel', {count:quote.revision, description:rateText(quote,tr)}), quote.note,
          tr(quote.id === acceptedId ? 'serviceVisitRates.approvedState' : 'serviceVisitRates.draftState')].filter(Boolean).join(' · ')}));
        row.append(description);
        if (editable && index === 0) {
          const accept = document.createElement('button');
          accept.type = 'button';
          ui.text(accept, 'acceptLatestQuote');
          const inFlight = accepting.get(acceptanceKey(scope, selection.id, quote.id));
          if (inFlight) {
            accept.disabled = true;
            inFlight.button = accept;
          }
          accept.onclick = () => void submit(accept, 'sbuild_accept_service_visit_quote', {
            p_visit_id: selection.id, p_quote_id: quote.id
          }, null, 'quoteAccepted', selection.id);
          row.append(' ', accept);
        }
        history.append(row);
      }
      if (quotes.data?.length) ui.clear(status);
      else ui.text(status,'quoteHistoryEmpty');
      await loadRecognition(selection, acceptedId, version);
    } catch {
      if (version === quoteGeneration) ui.text(status,'quoteHistoryUnavailable');
    }
  }

  const quoteDraft = () => JSON.stringify(['rate','worker','client','note'].map(key => quoteForm.elements[key]?.value));

  async function refresh() {
    const previous = visitSelect.value;
    const previousRate = quoteForm.elements.rate.value;
    clear();
    if (!scope || !panel.open) return;
    const version = generation;
    const { projectId } = scope;
    ui.text(status,'scopeLoading');
    try {
      const [rateResult, visitResult, preferredCurrency] = await Promise.all([
        sb.from('sbuild_service_rate_versions')
          .select('id,version,currency,worker_minor,client_minor').eq('project_id', projectId)
          .order('version', { ascending: false }),
        sb.from('sbuild_service_visits').select('id,title,scheduled_on,status')
          .eq('project_id', projectId).order('scheduled_on', { ascending: false }),
        getDefaultCurrency?.(projectId).catch(() => null)
      ]);
      if (version !== generation) return;
      if (!rateForm.elements.currency.value && currencies.includes(preferredCurrency)) {
        rateForm.elements.currency.value = preferredCurrency;
      }
      updateGuide();
      if (rateResult.error || visitResult.error) throw Error('Service rates unavailable');
      for (const rate of rateResult.data ?? []) rates.set(rate.id, rate);
      for (const visit of visitResult.data ?? []) visits.set(visit.id, visit);
      quoteForm.elements.rate.replaceChildren(optionLabel('serviceVisitRates.chooseRate', 'Оберіть версію'),
        ...Array.from(rates.values(), rate => {
          const option = new Option('', rate.id);
          ui.text(option, 'rateVersionLabel', tr => ({count:rate.version,description:rateText(rate,tr)}));
          return option;
        }));
      visitSelect.replaceChildren(optionLabel('serviceVisitRates.chooseVisit', 'Оберіть виїзд'),
        ...Array.from(visits.values(), visit => new Option(visit.scheduled_on + ' · ' + visit.title, visit.id)));
      if (visits.has(previous)) {
        visitSelect.value = previous;
        if (rates.has(previousRate)) quoteForm.elements.rate.value = previousRate;
      }
      rateForm.querySelector('fieldset').disabled = false;
      await loadQuotes();
    } catch {
      if (version === generation) ui.text(status,'scopeUnavailable');
    }
  }

  async function submit(button, rpc, params, idParameter, success, visitId) {
    const active = scope;
    const sentQuote = rpc === 'sbuild_quote_service_visit' ? quoteDraft() : null;
    if (!active || !panel.open || button.disabled || (visitId && visitSelect.value !== visitId)) return;
    const ticket = JSON.stringify([active.actor, active.projectId, rpc, params]);
    const acceptTicket = rpc === 'sbuild_accept_service_visit_quote'
      ? acceptanceKey(active, visitId, params.p_quote_id) : null;
    if (acceptTicket && accepting.has(acceptTicket)) return;
    const acceptance = acceptTicket ? { button } : null;
    if (acceptance) accepting.set(acceptTicket, acceptance);
    if (idParameter && !pending.has(ticket)) pending.set(ticket, crypto.randomUUID());
    const keepsFocus = acceptance && panel.ownerDocument?.activeElement === button;
    if (keepsFocus) button.setAttribute('aria-disabled', 'true');
    else button.disabled = true;
    const sameScope = () => scope === active && panel.open && (!visitId || visitSelect.value === visitId);
    try {
      const { data, error } = await sb.rpc(rpc, idParameter ? { ...params, [idParameter]: pending.get(ticket) } : params);
      if (!error && rpc === 'sbuild_prepare_service_visit_recognition' && data !== visitId) {
        throw new Error('Service visit recognition was not confirmed');
      }
      if (!error) pending.delete(ticket);
      if (!sameScope()) return;
      if (error) throw error;
      if (rpc === 'sbuild_record_service_rate_version') rateForm.reset();
      if (sentQuote !== null && sentQuote === quoteDraft()) quoteForm.reset();
      if (keepsFocus && panel.ownerDocument.activeElement === button) visitSelect.focus();
      await refresh();
      if (sameScope() && !status.textContent) ui.text(status,success);
    } catch {
      if (sameScope()) ui.text(status,'mutationUnconfirmed');
    } finally {
      if (acceptance) {
        accepting.delete(acceptTicket);
        acceptance.button.disabled = false;
      }
      if (keepsFocus) button.removeAttribute('aria-disabled');
      button.disabled = false;
    }
  }

  rateForm.onsubmit = event => {
    event.preventDefault();
    if (!scope) return;
    const values = rateForm.elements;
    try {
      const currency = values.currency.value;
      const worker = minorUnits(values.worker.value, currency);
      const client = minorUnits(values.client.value, currency);
      void submit(rateForm.querySelector('button'), 'sbuild_record_service_rate_version', {
        p_project_id: scope.projectId, p_currency: currency, p_worker_minor: worker, p_client_minor: client
      }, 'p_rate_version_id', 'rateSaved');
    } catch {
      ui.text(status,'invalidRateAmounts');
    }
  };

  quoteForm.onsubmit = event => {
    event.preventDefault();
    if (!scope || quoteForm.hidden) return;
    const values = quoteForm.elements;
    const rate = rates.get(values.rate.value);
    const visit = visits.get(visitSelect.value);
    if (!rate || visit?.status !== 'scheduled') return;
    try {
      const worker = minorUnits(values.worker.value, rate.currency, true);
      const client = minorUnits(values.client.value, rate.currency, true);
      const note = values.note.value.trim();
      if ((worker !== null || client !== null) && !note) {
        ui.text(status,'overrideReasonRequired');
        return;
      }
      void submit(quoteForm.querySelector('button'), 'sbuild_quote_service_visit', {
        p_visit_id: visit.id, p_rate_version_id: rate.id, p_worker_minor: worker, p_client_minor: client,
        p_note: note || null
      }, 'p_quote_id', 'quoteSaved', visit.id);
    } catch {
      ui.text(status,'invalidQuoteAmounts');
    }
  };

  visitSelect.onchange = () => { quoteForm.reset(); void loadQuotes(); };
  panel.addEventListener('toggle', () => void refresh());
  panel.hidden = true;
  clear();
  return {
    suspend() {
      scope = null;
      panel.hidden = true;
      panel.open = false;
      clear();
    },
    async setScope(next) {
      const owner = next?.profile?.active && next.profile.role === 'owner';
      const access = owner && next.actor && next.projectId && next.enabled;
      if (access && scope?.actor === next.actor && scope.projectId === next.projectId) return;
      if (!access || pendingActor !== next.actor) pending.clear();
      pendingActor = access ? next.actor : null;
      scope = access ? { actor: next.actor, projectId: next.projectId } : null;
      panel.hidden = !scope;
      if (!scope) panel.open = false;
      rateForm.reset();
      quoteForm.reset();
      await refresh();
    },
    refresh
  };
}
