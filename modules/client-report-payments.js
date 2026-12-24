import { localizedUi } from './app-language.js';

const money = new Intl.NumberFormat('uk-UA', { style: 'currency', currency: 'UAH' });

export function mountClientReportPayments({ sb, panel, getScope }) {
  const ui=localizedUi(panel.ownerDocument,'clientReportPaymentUi');
  const form = panel.querySelector('form');
  const picker = form.elements.payment;
  const confirmation = form.elements.confirm;
  const status = panel.querySelector('[role=status]');
  const list = panel.querySelector('ul');
  let generation = 0;
  let confirmedPayment = null;
  const key = scope => scope ? JSON.stringify([scope.actor, scope.p_project_id, scope.p_start, scope.p_end]) : '';
  function clear() {
    generation++;
    confirmedPayment = null;
    form.reset();
    form.hidden = true;
    picker.replaceChildren();
    list.replaceChildren();
    ui.clear(status);
  }
  const current = (scope, request) => generation === request && panel.open && key(scope) === key(getScope());

  async function load({ afterReversal = false } = {}) {
    clear();
    const scope = getScope();
    if (!scope || !panel.open) return;
    if (afterReversal) ui.text(status,'reversalLoading');
    const request = generation;
    const { actor, ...filters } = scope;
    try {
      const [attributed, payments] = await Promise.all([
        sb.rpc('sbuild_client_report_payments', filters, { get: true }),
        sb.from('sbuild_project_finance_history').select('id,occurred_on,description,amount_cents')
          .eq('project_id', filters.p_project_id).eq('kind', 'customer_payment').eq('reversed', false)
          .order('occurred_on', { ascending: false }).limit(100),
      ]);
      if (!current(scope, request)) return;
      if (attributed.error || payments.error || !Array.isArray(attributed.data) || !Array.isArray(payments.data)) {
        throw new Error();
      }
      const linked = new Set();
      for (const payment of attributed.data) {
        linked.add(payment.payment_id);
        const item = panel.ownerDocument.createElement('li');
        item.textContent = payment.occurred_on + ' · ' + money.format(Number(payment.amount_cents) / 100);
        list.append(item);
      }
      for (const payment of payments.data) {
        if (!linked.has(payment.id)) picker.add(new Option([
          payment.occurred_on, payment.description, money.format(Number(payment.amount_cents) / 100)
        ].filter(Boolean).join(' · '), payment.id));
      }
      form.hidden = !picker.length;
      if(linked.size)ui.clear(status);else ui.text(status,'empty');
    } catch {
      if (current(scope, request)) ui.text(status,'unavailable');
    }
  }
  panel.addEventListener('toggle', load);
  picker.addEventListener('change', () => {
    if (confirmedPayment === picker.value) return;
    confirmedPayment = null;
    confirmation.checked = false;
  });
  confirmation.addEventListener('change', () => {
    confirmedPayment = confirmation.checked && picker.value ? picker.value : null;
  });
  form.onsubmit = async event => {
    event.preventDefault();
    const scope = getScope();
    const request = generation;
    const button = event.submitter;
    if (!scope || !current(scope, request) || !confirmation.checked || !picker.value || confirmedPayment !== picker.value || button.disabled) return;
    const { actor, ...filters } = scope;
    const paymentId = picker.value;
    button.disabled = true;
    try {
      const { data, error } = await sb.rpc('sbuild_confirm_client_report_payment', {
        ...filters, p_payment_id: paymentId, p_confirm: true
      });
      if (!current(scope, request)) return;
      if (error || data !== paymentId) throw error || new Error('Payment attribution was not confirmed');
      await load();
    } catch {
      if (current(scope, request)) ui.text(status,'notConfirmed');
    } finally {
      button.disabled = false;
    }
  };
  return {
    reset() { panel.open = false; panel.hidden = true; clear(); },
    show() { panel.hidden = false; },
    invalidateReversal(projectId) {
      if (!projectId || !panel.open || getScope()?.p_project_id !== projectId) return;
      void load({ afterReversal: true });
    },
  };
}
