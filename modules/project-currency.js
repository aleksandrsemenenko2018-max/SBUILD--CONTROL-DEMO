import {getAppLanguage,translateAppText} from './app-language.js';

const currencies = ['UAH', 'USD', 'EUR', 'PLN'];

function projectPreference(data) {
  const setting = Array.isArray(data) && data.length === 1 ? data[0] : null;
  if (!setting || !currencies.includes(setting.currency) ||
    (typeof setting.revision === 'number' && !Number.isSafeInteger(setting.revision)) ||
    !/^(0|[1-9]\d*)$/.test(String(setting.revision))) throw Error('Invalid project currency response');
  return { currency: setting.currency, revision: String(setting.revision) };
}

export function mountProjectCurrency({ sb, panel }) {
  panel.innerHTML = `
    <summary data-i18n="currencyUi.preferences">Валюта об’єкта</summary>
    <p data-i18n="currencyUi.explain">Валюта за замовчуванням для нових операцій із явним зазначенням валюти. Попередні записи зберігають свої валюти.</p>
    <p data-project-currency-value></p>
    <form hidden>
      <label><span data-i18n="currencyUi.currencyNew">Валюта нових операцій</span> <select name="currency" required></select></label>
      <button type="submit" data-i18n="currencyUi.saveCurrency">Зберегти валюту об’єкта</button>
    </form>
    <p role="status"></p>`;
  const language=getAppLanguage(panel.ownerDocument);
  const label=(node,key,parameters)=>language?language.setText(node,'currencyUi.'+key,parameters):
    (node.textContent=translateAppText('uk','currencyUi.'+key,parameters));
  const clear=node=>language?language.setPlainText(node,''):(node.textContent='');
  language?.render();
  const current = panel.querySelector('[data-project-currency-value]');
  const form = panel.querySelector('form');
  const select = form.elements.currency;
  const button = form.querySelector('button');
  const message = panel.querySelector('[role="status"]');
  const pending = new Map();
  let scope = null;
  let preference = null;
  let generation = 0;
  select.replaceChildren(...currencies.map(currency => new Option(currency, currency)));
  panel.hidden = true;

  function publish(projectId, setting) {
    panel.dispatchEvent(new CustomEvent('sbuild:project-currency', {
      bubbles: true,
      detail: { projectId, currency: setting?.currency ?? null, revision: setting?.revision ?? null }
    }));
  }

  async function refresh() {
    const request = ++generation;
    const context = scope;
    preference = null;
    form.hidden = true;
    clear(current);
    button.disabled = false;
    clear(message);
    if (!context) return;

    label(message,'loadingCurrency');
    try {
      const { data, error } = await sb.rpc('sbuild_project_currency', { p_project_id: context.projectId });
      if (request !== generation) return;
      if (error) throw error;
      preference = projectPreference(data);
      label(current,'current',{message:preference.currency});
      select.value = preference.currency;
      form.hidden = !context.owner;
      clear(message);
      publish(context.projectId, preference);
    } catch {
      if (request !== generation) return;
      label(message,'currencyUnavailable');
      publish(context.projectId, null);
    }
  }

  form.onsubmit = async event => {
    event.preventDefault();
    const context = scope;
    const request = generation;
    const currency = select.value;
    if (!context?.owner || !preference || button.disabled || !currencies.includes(currency)) return;
    const params = { p_project_id: context.projectId, p_currency: currency, p_expected_revision: preference.revision };
    const ticket = JSON.stringify([context.actor, params]);
    if (!pending.has(ticket)) pending.set(ticket, crypto.randomUUID());
    button.disabled = true;
    label(message,'currencySaving');
    try {
      const { error } = await sb.rpc('sbuild_set_project_currency', { ...params, p_change_id: pending.get(ticket) });
      if (!error || error.code === '40001') pending.delete(ticket);
      if (request !== generation) return;
      if (error?.code === '40001') {
        await refresh();
        if (scope === context && preference) label(message,'currencyChanged');
        return;
      }
      if (error?.code === 'PGRST202' || error?.code === '42883' || error?.code === '42501') {
        preference = null;
        form.hidden = true;
        clear(current);
        publish(context.projectId, null);
        label(message,'currencyUnavailable');
        return;
      }
      if (error) throw error;
      await refresh();
      if (scope === context && preference) label(message,'currencySaved');
    } catch {
      if (request === generation) label(message,'currencyNotSaved');
    } finally {
      if (request === generation) button.disabled = false;
    }
  };

  return {
    async setScope(next) {
      const accessible = next?.profile?.active && next.actor && next.projectId;
      const owner = accessible && next.profile.role === 'owner';
      if (accessible && scope?.actor === next.actor && scope.projectId === next.projectId && scope.owner === owner) return;
      if (!accessible || scope?.actor !== next.actor || (scope?.owner && !owner)) pending.clear();
      if (scope) publish(scope.projectId, null);
      scope = accessible ? { actor: next.actor, projectId: next.projectId, owner } : null;
      panel.hidden = !scope;
      if (!scope) panel.open = false;
      await refresh();
    },
    refresh
  };
}
