import {getAppLanguage,translateAppText} from './app-language.js';

const kinds = ['customer_charge', 'customer_payment', 'customer_advance', 'customer_refund', 'transport_expense'];
const localeFor = {uk:'uk-UA',ru:'ru-RU',en:'en-GB'};
const modes = new Map([
  ['customer', [
    { key: 'charged', value: month => month.customer_charge },
    { key: 'receipts', value: month => month.customer_payment + month.customer_advance }
  ]],
  ['cash', [
    { key: 'payments', value: month => month.customer_payment },
    { key: 'advances', value: month => month.customer_advance },
    { key: 'refunds', value: month => month.customer_refund }
  ]],
  ['transport', [{ key: 'transport', value: month => month.transport_expense }]]
]);

function dateOnly(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date;
}

export function reportMonthRange(from, to) {
  const start = dateOnly(from);
  const end = dateOnly(to);
  if (!start || !end || start > end) throw new Error('Вкажіть коректний період.');
  const count = (end.getUTCFullYear() - start.getUTCFullYear()) * 12 +
    end.getUTCMonth() - start.getUTCMonth() + 1;
  if (count > 12) throw new Error('Оберіть період у межах 12 календарних місяців.');

  const month = new Date(start.getTime());
  month.setUTCDate(1);
  const keys = [];
  for (let index = 0; index < count; index++) {
    keys.push(month.toISOString().slice(0, 7));
    month.setUTCMonth(month.getUTCMonth() + 1);
  }
  return { from, to, keys };
}

export function groupRecordedFinance(range, entries) {
  const months = new Map(range.keys.map(key => [key, {
    key, ...Object.fromEntries(kinds.map(kind => [kind, 0n]))
  }]));
  let included = 0;
  for (const entry of entries) {
    if (entry.reversed || !kinds.includes(entry.kind) || !dateOnly(entry.occurred_on) ||
      entry.occurred_on < range.from || entry.occurred_on > range.to) continue;
    const month = months.get(entry.occurred_on.slice(0, 7));
    if (!month) continue;
    month[entry.kind] += BigInt(entry.amount_cents);
    included++;
  }
  return { months: [...months.values()], included };
}

function formatLocalDate(date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')].join('-');
}

export function mountProjectFinanceChart({ supabase, hasOwnerAccess, getProjectId, formatCents }) {
  const panel = document.getElementById('projectLedgerChart');
  const form = document.getElementById('financeChartForm');
  const status = document.getElementById('financeChartStatus');
  const chart = document.getElementById('financeChartResult');
  const mode = form.elements.mode;
  const language=getAppLanguage(panel.ownerDocument);
  const plain=(node,value)=>language?language.setPlainText(node,value):(node.textContent=value);
  const translate=(key,params)=>translateAppText(language?.language,'financeChart.'+key,params);
  const label=(node,key,params)=>{
    if(language)language.setText(node,'financeChart.'+key,params);
    else node.textContent=translate(key,typeof params==='function'
      ?params((token,parameters)=>translateAppText('uk',token,parameters)):params);
    return node;
  };
  mode.add(label(new Option('','material-issues'),'material'));
  const today = new Date();
  const start = new Date(today.getFullYear(), today.getMonth() - 5, 1);
  form.elements.from.value = formatLocalDate(start);
  form.elements.to.value = formatLocalDate(today);
  let revision = 0;
  let result = null;
  let showingMaterialIssues = false;

  const make = (tag, text) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const colour = (element, index) => { element.classList.add('finance-chart-series-' + index); };
  const text=(tag,key,params)=>label(make(tag),key,params);
  const monthName = key => new Intl.DateTimeFormat(localeFor[language?.language]||'uk-UA',
    {month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(key+'-01T00:00:00Z'));

  function render() {
    if (!result || !hasOwnerAccess()) return;
    const series = modes.get(mode.value);
    const showTable = Boolean(chart.querySelector('details')?.open);
    const { range, months, included } = result;
    chart.replaceChildren(text('p','range',{start:range.from,end:range.to}));
    if (!included) {
      chart.append(text('p','empty'));
      return;
    }

    const rows = months.map(month => ({ key: month.key, values: series.map(item => item.value(month)) }));
    const maximum = rows.flatMap(row => row.values).reduce((max, value) => value > max ? value : max, 0n);
    if (!maximum) {
      chart.append(text('p','emptyMetric'));
      return;
    }
    const graphic = make('div');
    graphic.className = 'finance-chart-graphic';
    graphic.setAttribute('aria-hidden', 'true');

    const legend = make('ul');
    legend.className = 'finance-chart-legend';
    series.forEach(({ key }, index) => {
      const item = text('li',key);
      colour(item, index);
      legend.append(item);
    });
    const axis = make('div');
    axis.className = 'finance-chart-axis';
    axis.append(make('span', '0 грн'), make('span', formatCents(maximum)));
    graphic.append(legend, axis);

    const table = make('table');
    const header = make('tr');
    for (const key of ['month',...series.map(item=>item.key)]) {
      const th=text('th',key);
      th.scope = 'col';
      header.append(th);
    }
    const head = make('thead');
    head.append(header);
    const body = make('tbody');
    table.append(head, body);

    for (const { key, values } of rows) {
      const group = make('div');
      group.className = 'finance-chart-month';
      group.append(text('div','monthValue',()=>({date:monthName(key)})));
      const bars = make('div');
      bars.className = 'finance-chart-bars';
      values.forEach((value, index) => {
        const bar = make('div');
        colour(bar, index);
        bar.style.width = Number(value * 10000n / maximum) / 100 + '%';
        if (value > 0n) bar.style.minWidth = '2px';
        bar.title = translate(series[index].key) + ' · ' + formatCents(value);
        bars.append(bar);
      });
      group.append(bars);
      graphic.append(group);

      const row = make('tr');
      const month = text('th','monthValue',()=>({date:monthName(key)}));
      month.scope = 'row';
      row.append(month, ...values.map(value => make('td', formatCents(value))));
      body.append(row);
    }
    const details = make('details');
    details.open = showTable;
    const scroll = make('div');
    scroll.className = 'finance-chart-table';
    scroll.tabIndex=0;
    scroll.setAttribute('role','region');
    scroll.setAttribute('aria-label',translate('scroll'));
    scroll.setAttribute('data-i18n-label','financeChart.scroll');
    scroll.addEventListener('keydown',event=>{
      if(event.target!==scroll||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||scroll.scrollWidth<=scroll.clientWidth)return;
      if(event.key!=='ArrowLeft'&&event.key!=='ArrowRight')return;
      event.preventDefault();
      scroll.scrollLeft+=(event.key==='ArrowRight'?1:-1)*40;
    });
    scroll.append(table);
    details.append(text('summary','showTable'),scroll);
    chart.append(graphic, details);
  }

  async function load() {
    const version = ++revision;
    result = null;
    chart.replaceChildren();
    plain(status,'');
    const pid = getProjectId();
    if (!panel.open || !hasOwnerAccess() || !pid) return;

    let range;
    try {
      range = reportMonthRange(form.elements.from.value, form.elements.to.value);
    } catch (error) {
      const token=error.message==='Вкажіть коректний період.'?'invalidRange':
        error.message==='Оберіть період у межах 12 календарних місяців.'?'longRange':null;
      token?label(status,token):plain(status,error.message);
      return;
    }

    label(status,'loading');
    showingMaterialIssues = mode.value === 'material-issues';
    if (showingMaterialIssues) {
      try {
        const { data, error } = await supabase.rpc('sbuild_material_issue_margin', {
          p_project_id: pid, p_start: range.from, p_end: range.to
        });
        if (version !== revision || !hasOwnerAccess()) return;
        if (error || !Array.isArray(data) || data.length !== 1) throw error || new Error('Invalid material issue totals');
        const totals = data[0];
        const amounts = [
          ['issueCost', totals.cost_cents],
          ['issueCustomer', totals.customer_value_cents],
          ['issueMargin', totals.margin_cents]
        ];
        const summary = make('ul');
        for(const [key,value] of amounts){
          const amount=formatCents(BigInt(value));
          summary.append(text('li','valueLine',t=>({name:t('financeChart.'+key),message:amount})));
        }
        const context=make('p');
        context.append(text('span','priceCount',{count:totals.priced_issues}),' ',
          text('span','noPriceCount',{count:totals.unpriced_issues}),' ',text('span','estimate'));
        chart.replaceChildren(
          text('p','rangeIssues',{start:range.from,end:range.to}),
          summary,
          context,
        );
        plain(status,'');
      } catch {
        if (version === revision) label(status,'issueUnavailable');
      }
      return;
    }
    const entries = [];
    const size = 200;
    try {
      for (let offset = 0;; offset += size) {
        const { data, error } = await supabase.from('sbuild_project_finance_history')
          .select('kind,amount_cents,occurred_on,reversed').eq('project_id', pid)
          .eq('reversed', false).neq('kind', 'reversal').gte('occurred_on', range.from).lte('occurred_on', range.to)
          .order('id').range(offset, offset + size - 1);
        if (version !== revision || !hasOwnerAccess()) return;
        if (error) throw error;
        entries.push(...(data || []));
        if (!data || data.length < size) break;
      }
      result = { range, ...groupRecordedFinance(range, entries) };
      plain(status,'');
      render();
    } catch {
      if (version === revision) label(status,'chartUnavailable');
    }
  }

  form.addEventListener('submit', event => { event.preventDefault(); void load(); });
  mode.addEventListener('change', () => {
    if (mode.value === 'material-issues' || showingMaterialIssues) void load();
    else render();
  });
  panel.addEventListener('toggle', load);

  return {
    refresh: () => { if (panel.open) void load(); },
    clear: () => { revision++; result = null; chart.replaceChildren(); plain(status,''); }
  };
}
