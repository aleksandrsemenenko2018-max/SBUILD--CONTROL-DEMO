import { todayInKyiv } from "./timekeeping-payroll.js";
import { mountProjectFinanceChart } from "./project-finance-chart.js";
import {getAppLanguage,translateAppText} from './app-language.js';

const kindLabels = new Map([
  ['customer_charge', 'Нараховано замовнику'],
  ['customer_payment', 'Оплата від замовника'],
  ['customer_advance', 'Аванс від замовника'],
  ['customer_refund', 'Повернення замовнику'],
  ['transport_expense', 'Транспортні витрати'],
  ['reversal', 'Сторнування']
]);
const currency = new Intl.NumberFormat('uk-UA', { style: 'currency', currency: 'UAH' });

export function parseLedgerAmount(value) {
  const match = /^(\d{1,13})(?:[.,](\d{1,2}))?$/.exec(value.trim());
  if (!match) throw new Error('Вкажіть суму в гривнях, до двох знаків після коми.');
  const cents = BigInt(match[1]) * 100n + BigInt((match[2] || '').padEnd(2, '0'));
  if (cents <= 0n || cents > 100000000000000n) throw new Error('Сума поза допустимим діапазоном.');
  return Number(cents);
}

export function ledgerTotals(row) {
  const cents = field => BigInt(row?.[field] ?? 0);
  const charges = cents('charged_cents');
  const payments = cents('paid_cents');
  const advances = cents('advance_cents');
  const refunds = cents('refunded_cents');
  const transport = cents('transport_cents');
  const balance = charges + refunds - payments - advances;
  return { charges, payments, advances, refunds, transport, balance };
}

export function convertRecordedMinor(originalMinor, quote) {
  const match = /^(\d+)(?:\.(\d{1,8}))?$/u.exec(quote);
  if (!Number.isSafeInteger(originalMinor) || originalMinor <= 0 || !match) throw new Error('Некоректна сума або курс.');
  const fraction = match[2] ?? '';
  const scale = 10n ** BigInt(fraction.length);
  const factor = BigInt(match[1] + fraction);
  const uahMinor = (2n * BigInt(originalMinor) * factor + scale) / (2n * scale);
  if (uahMinor <= 0n || uahMinor > 100000000000000n) throw new Error('Перерахована сума поза допустимими межами.');
  return uahMinor;
}

function formatCents(cents) {
  const absolute = cents < 0n ? -cents : cents;
  const fraction = String(absolute % 100n).padStart(2, '0');
  const whole = cents < 0n && absolute < 100n ? -0 : cents / 100n;
  return currency.formatToParts(whole)
    .map(part => part.type === 'fraction' ? fraction : part.value).join('');
}

function today() {
  return todayInKyiv();
}

export function mountProjectLedger(supabase, hasOwnerAccess, getProjectId, onConfirmedEntry = () => {}) {
  const panel = document.getElementById('projectLedger');
  const language=getAppLanguage(panel.ownerDocument);
  const local=(node,key,params)=>{
    const token='ledgerEntry.'+key;
    if(language)language.setText(node,token,params);
    else node.textContent=translateAppText('uk',token,typeof params==='function'
      ?params((key,value)=>translateAppText('uk',key,value)):params);
    return node;
  };
  const translate=(key,params)=>translateAppText(language?.language,'ledgerEntry.'+key,params);
  const plain=(node,text)=>language?language.setPlainText(node,text):(node.textContent=text);
  const form = document.getElementById('projectLedgerForm');
  const summary = document.getElementById('projectLedgerSummary');
  const history = document.getElementById('projectLedgerHistory');
  const status = document.getElementById('projectLedgerStatus');
  const more = document.getElementById('projectLedgerMore');
  const reload = document.getElementById('projectLedgerReload');
  const fieldset = form.querySelector('fieldset');
  const paymentCurrency = form.elements.paymentCurrency;
  const quoteField = form.querySelector('[data-payment-quote-field]');
  const amountLabel = form.querySelector('[data-payment-amount-label]');
  const quoteSelect = form.elements.paymentQuote;
  const quoteButton = form.querySelector('[data-load-payment-quotes]');
  const sourcesButton = panel.querySelector('[data-payment-origins]');
  const sources = panel.querySelector('[data-payment-origin-rows]');
  const fxCodes = new Set(['USD','EUR','PLN']);
  let selectedFx = new Map();
  let quoteSequence = 0;
  function reloadQuoteControls() {
    ++quoteSequence;
    selectedFx.clear();
    if (!quoteField) return;
    const visible = form.elements.kind.value === 'customer_payment';
    paymentCurrency.disabled = !visible;
    if (!visible) paymentCurrency.value = 'UAH';
    const enabled = visible && fxCodes.has(paymentCurrency.value);
    quoteField.classList.toggle('hidden', !enabled);
    enabled?local(amountLabel,'amount',{message:paymentCurrency.value}):local(amountLabel,'uah');
    quoteSelect.replaceChildren(local(new Option('',''),'chooseQuote'));
    quoteButton.disabled = false;
  }
  const charts = mountProjectFinanceChart({ supabase, hasOwnerAccess, getProjectId, formatCents });
  const pageSize = 50;
  let revision = 0;
  let nextPage = 0;
  let currentProject = null;
  const pending = new Map();
  const saving = new Set();

  form.elements.occurredOn.value = today();
  for(const kind of kindLabels.keys()){
    if(kind!=='reversal')form.elements.kind.add(local(new Option('',kind),'kind.'+kind));
  }

  function reset() {
    revision++;
    currentProject = null;
    nextPage = 0;
    fieldset.disabled = true;
    summary.replaceChildren();
    history.replaceChildren();
    sources?.replaceChildren();
    reloadQuoteControls();
    more.hidden = true;
    more.disabled = false;
    plain(status,'');
  }

  function renderSummary(row) {
    const { charges, payments, advances, refunds, transport, balance } = ledgerTotals(row);
    const items = [
      ['charged', charges], ['payments', payments], ['advances', advances],
      ['refunds', refunds], ['transport', transport],
      [balance < 0n ? 'credit' : 'owed', balance < 0n ? -balance : balance]
    ];
    for (const [label, amount] of items) {
      const line = document.createElement('li');
      local(line,'summaryEntry',t=>({name:t('ledgerEntry.'+label),message:formatCents(amount)}));
      summary.append(line);
    }
  }

  async function save(input) {
    if (!hasOwnerAccess() || input.p_project_id !== currentProject) return;
    const signature = JSON.stringify(input);
    if (saving.has(signature)) return;
    const operation = pending.get(signature) ?? crypto.randomUUID();
    pending.set(signature, operation);
    saving.add(signature);
    const version = revision;
    fieldset.disabled = true;
    local(status,'saving');
    try {
      const method = input.p_currency ? 'sbuild_record_foreign_customer_payment' : 'sbuild_record_project_finance_entry';
      const { data, error } = await supabase.rpc(method, { p_id: operation, ...input });
      if (error) throw error;
      pending.delete(signature);
      if (version !== revision) return;
      if (data === operation && hasOwnerAccess()) {
        onConfirmedEntry({ kind: input.p_kind, occurredOn: input.p_occurred_on, projectId: input.p_project_id });
      }
      if (input.p_kind !== 'reversal') {
        form.elements.amount.value = '';
        form.elements.description.value = '';
      }
      await load();
    } catch (error) {
      if (version !== revision) return;
      local(status,'saveError',{message:error.message||''});
      fieldset.disabled = false;
    } finally {
      saving.delete(signature);
    }
  }

  function renderRow(entry) {
    const item = document.createElement('li');
    const line = document.createElement('span');
    local(line,entry.reversed?'reversedRow':'row',t=>({date:entry.occurred_on,
      role:t('ledgerEntry.'+(kindLabels.has(entry.kind)?'kind.'+entry.kind:'unknown')),
      message:formatCents(BigInt(entry.amount_cents)),name:entry.description}));
    item.append(line);
    if(!entry.reversed&&entry.kind!=='reversal'){
      const reverse = document.createElement('button');
      reverse.type = 'button';
      local(reverse,'reverse');
      reverse.onclick = async () => {
        if (fieldset.disabled) return;
        const reason = window.prompt(translate('reversePrompt'));
        if (!reason?.trim()) return;
        if (reason.trim().length > 240) { local(status,'reasonLong'); return; }
        await save({
          p_project_id: currentProject, p_kind: 'reversal', p_amount_cents: null,
          p_occurred_on: today(), p_description: reason.trim(), p_reverses_entry_id: entry.id
        });
      };
      item.append(' ', reverse);
    }
    history.append(item);
  }

  async function loadHistory(pid, offset) {
    const { data, error } = await supabase.from('sbuild_project_finance_history')
      .select('id,kind,amount_cents,occurred_on,description,reversed')
      .eq('project_id', pid).order('occurred_on', { ascending: false })
      .order('recorded_at', { ascending: false }).order('id', { ascending: false })
      .range(offset, offset + pageSize);
    if (error) throw error;
    return data || [];
  }

  function addHistory(rows) {
    if (!nextPage && !rows.length) {
      const empty = document.createElement('li');
      local(empty,'empty');
      history.append(empty);
    }
    rows.slice(0, pageSize).forEach(renderRow);
    nextPage += pageSize;
    more.hidden = rows.length <= pageSize;
  }

  async function load() {
    reset();
    if (!panel.open || !hasOwnerAccess()) { charts.clear(); return; }
    charts.refresh();
    const pid = getProjectId();
    if (!pid) return;
    currentProject = pid;
    const version = revision;
    local(status,'loading');
    try {
      const [aggregate, rows] = await Promise.all([
        supabase.from('sbuild_project_finance_balances')
          .select('charged_cents,paid_cents,advance_cents,refunded_cents,transport_cents').eq('project_id', pid).maybeSingle(),
        loadHistory(pid, 0)
      ]);
      if (version !== revision || !hasOwnerAccess()) return;
      if (aggregate.error) throw aggregate.error;
      renderSummary(aggregate.data);
      addHistory(rows);
      plain(status,'');
      fieldset.disabled = false;
    } catch {
      if (version === revision) local(status,'unavailable');
    }
  }

  more.onclick = async () => {
    const version = revision;
    more.disabled = true;
    try {
      const rows = await loadHistory(currentProject, nextPage);
      if (version === revision) addHistory(rows);
    } catch {
      if (version === revision) local(status,'moreError');
    } finally {
      if (version === revision) more.disabled = false;
    }
  };

  form.onsubmit = event => {
    event.preventDefault();
    if (fieldset.disabled) return;
    try {
      const data = new FormData(form);
      const kind = data.get('kind');
      const description = data.get('description').trim();
      if (!kindLabels.has(kind) || kind === 'reversal') throw new Error('Оберіть тип операції.');
      if (!description) {
        local(status,'descriptionRequired');
        form.elements.description.focus();
        return;
      }
      if (kind === 'customer_payment' && fxCodes.has(paymentCurrency?.value)) {
        const quote = selectedFx.get(quoteSelect.value);
        const day = data.get('occurredOn');
        if (!quote || quote.effective_on !== day || quote.currency !== paymentCurrency.value || quote.project_id !== currentProject)
          throw new Error('Завантажте й виберіть чинний для дати курс цього об’єкта.');
        const amount = parseLedgerAmount(data.get('amount'));
        const preview = formatCents(convertRecordedMinor(amount,quote.uah_per_unit));
        if (!window.confirm(translate('fxConfirm', { name: quote.currency, message: preview, quantity: quote.uah_per_unit }))) return;
        void save({ p_project_id: currentProject, p_occurred_on: day, p_description: description,
          p_currency: quote.currency, p_original_minor: amount, p_quote_id: quote.operation_id });
        return;
      }
      void save({
        p_project_id: currentProject, p_kind: kind, p_amount_cents: parseLedgerAmount(data.get('amount')),
        p_occurred_on: data.get('occurredOn'), p_description: description, p_reverses_entry_id: null
      });
    } catch (error) {
      const key=['invalidKind','invalidAmount','amountRange','quoteRequired','invalidQuoteAmount','convertedRange']
        .find(key=>translateAppText('uk','ledgerEntry.'+key)===error?.message);
      if(key)local(status,key);else plain(status,error.message);
    }
  };
  for (const input of [form.elements.kind, form.elements.occurredOn, paymentCurrency]) {
    input?.addEventListener('change', reloadQuoteControls);
  }
  if (quoteButton) quoteButton.onclick = async () => {
    reloadQuoteControls();
    if (fieldset.disabled || !hasOwnerAccess() || !currentProject || !fxCodes.has(paymentCurrency.value)) return;
    const version = revision, sequence = quoteSequence, day = form.elements.occurredOn.value,
      currency = paymentCurrency.value, pid = currentProject;
    const current = () => version === revision && sequence === quoteSequence && hasOwnerAccess();
    quoteButton.disabled = true;
    try {
      const { data, error } = await supabase.rpc('sbuild_project_fx_quote_history', {
        p_project_id: pid,p_currency: currency,p_effective_on: day,p_limit: 30
      });
      if (!current()) return;
      if (error || !Array.isArray(data)) throw Error();
      const valid = data.filter(q => q.project_id === pid && q.currency === currency &&
        q.effective_on === day && /^\d+(?:\.\d{1,8})?$/u.test(q.uah_per_unit) && q.operation_id);
      selectedFx = new Map(valid.map(q => [q.operation_id,q]));
      quoteSelect.replaceChildren(local(new Option('',''),'chooseQuote'), ...valid.map(q =>
        new Option(q.uah_per_unit + ' грн · v' + q.revision + ' · ' + q.source_label,q.operation_id)));
      valid.length?plain(status,''):local(status,'quoteEmpty');
    } catch { if (current()) local(status,'quoteError'); }
    finally { if (current()) quoteButton.disabled = false; }
  };
  if (sourcesButton) sourcesButton.onclick = async () => {
    if (!hasOwnerAccess() || !currentProject) return;
    const version=revision;
    const { data,error } = await supabase.from('sbuild_project_payment_currency_sources')
      .select('effective_on,currency,original_minor,uah_per_unit,quote_id').eq('project_id',currentProject)
      .order('effective_on',{ascending:false}).limit(50);
    if (version !== revision || !hasOwnerAccess()) return;
    sources.replaceChildren();
    if (error || !Array.isArray(data)) {
      local(status,'originsError');
      return;
    }
    if (!data.length) local(status,'originsEmpty');
    for (const row of data) {
      const number = BigInt(row.original_minor);
      const item = document.createElement('li');
      item.textContent = row.effective_on + ' · ' + (number / 100n) + ',' +
        (number % 100n).toString().padStart(2,'0') + ' ' + row.currency + ' · курс ' + row.uah_per_unit + ' грн';
      sources.append(item);
    }
  };
  reloadQuoteControls();
  reload.onclick = load;
  panel.addEventListener('toggle', load);
  return { load, clear: () => { pending.clear(); charts.clear(); reset(); } };
}
