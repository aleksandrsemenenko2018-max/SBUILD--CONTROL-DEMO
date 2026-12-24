import { localizedUi, translateAppText } from './app-language.js';
const supervisorRoles = ['owner', 'foreman', 'technical_director'];
const issueColumns = 'movement_id,zone_id,worker_id,material_name,unit,quantity,settled_quantity';
const stale = 'Об’єкт або обліковий запис змінився.';

function quantityFrom(value) {
  const text = String(value ?? '').trim();
  if (!/^\d+(?:\.\d{1,3})?$/.test(text) || Number(text) <= 0 || Number(text) > 1e9) {
    throw new Error('Вкажіть додатну кількість із точністю до 0,001.');
  }
  return Number(text);
}

export function createMaterialCustody(sb, getContext, createId = () => crypto.randomUUID()) {
  let generation = 0;
  let actor;
  const pending = new Map();

  function capture() {
    const scope = getContext();
    if (scope.actor !== actor) {
      reset();
      actor = scope.actor;
    }
    return { ...scope, generation, manager: supervisorRoles.includes(scope.role) };
  }

  function current(scope) {
    const next = getContext();
    return scope.generation === generation && scope.actor === next.actor &&
      scope.project === next.project && scope.role === next.role;
  }

  function reset() {
    generation++;
    pending.clear();
  }

  async function read(scope) {
    if (!current(scope) || !scope.actor || !scope.project) throw new Error(stale);
    const issues = sb.from('sbuild_material_worker_issues').select(issueColumns)
      .eq('project_id', scope.project).order('issued_at', { ascending: false });
    const [list, roster, zones] = await Promise.all([
      scope.manager ? issues : issues.eq('worker_id', scope.actor),
      scope.manager ? sb.rpc('sbuild_work_assignment_roster', { p_project_id: scope.project }) : { data: [] },
      scope.manager ? sb.from('sbuild_zones').select('id,name').eq('project_id', scope.project).order('name') : { data: [] },
    ]);
    if (!current(scope)) throw new Error(stale);
    for (const result of [list, roster, zones]) if (result.error) throw result.error;
    return { scope, issues: list.data ?? [], workers: roster.data ?? [], zones: zones.data ?? [] };
  }

  function send(scope, name, payload) {
    if (!current(scope) || !scope.actor || !scope.project) throw new Error(stale);
    const key = JSON.stringify([scope.actor, scope.project, name, payload]);
    let operation = pending.get(key);
    if (!operation) {
      operation = { id: createId(), key, scope, name, payload };
      pending.set(key, operation);
    }
    return transmit(scope, operation);
  }

  function transmit(scope, operation) {
    if (operation.inFlight) return operation.inFlight;
    operation.inFlight = Promise.resolve().then(async () => {
      if (!current(scope)) throw new Error(stale);
      const { data, error } = await sb.rpc(operation.name, { p_operation_id: operation.id, ...operation.payload });
      if (error) throw error;
      const confirmed = operation.name === 'sbuild_issue_material_to_worker'
        ? typeof data === 'string' && data.length > 0 : data === true;
      if (!confirmed) throw new Error('Не отримано підтвердження від складу.');
      if (pending.get(operation.key) === operation) pending.delete(operation.key);
    }).finally(() => { operation.inFlight = null; });
    return operation.inFlight;
  }

  function issue({ scope, workers, zones }, input) {
    if (!scope.manager || !workers.some(worker => worker.user_id === input.worker) ||
        !zones.some(zone => zone.id === input.zone)) throw new Error('Оберіть працівника і зону цього об’єкта.');
    const material = String(input.material ?? '').trim();
    const unit = String(input.unit ?? '').trim();
    if (!material || !unit) throw new Error('Вкажіть матеріал та одиницю виміру.');
    if (input.request && !(scope.requests || []).some(request =>
      request.id === input.request && request.zone_id === input.zone &&
      request.material_name.trim() === material && request.unit.trim() === unit)) {
      throw new Error('Матеріал, зона й одиниця мають збігатися з погодженою заявкою.');
    }
    const pricing = {};
    for (const [field, parameter] of [['purchase', 'p_purchase_price'], ['customer', 'p_customer_price']]) {
      if (input[field] == null || input[field] === '') continue;
      const price = Number(input[field]);
      if (!/^\d+(?:\.\d{1,2})?$/.test(input[field]) || price > 1e9) {
        throw new Error('Вкажіть невід’ємну ціну з точністю до копійки.');
      }
      pricing[parameter] = price;
    }
    return send(scope, 'sbuild_issue_material_to_worker', {
      p_project_id: scope.project, p_zone_id: input.zone, p_worker_id: input.worker,
      p_material_name: material, p_unit: unit, p_quantity: quantityFrom(input.quantity),
      ...(input.request ? { p_request_id: input.request } : {}), ...pricing,
    });
  }

  function settle({ scope, issues }, issueId, kind, value) {
    const row = issues.find(issue => issue.movement_id === issueId);
    if (!row || (kind === 'return' ? !scope.manager : kind !== 'consume' || row.worker_id !== scope.actor)) {
      throw new Error('Ця дія недоступна для вибраної видачі.');
    }
    return send(scope, 'sbuild_settle_worker_material', {
      p_issue_id: issueId, p_kind: kind, p_quantity: quantityFrom(value),
    });
  }

  function retries(scope) {
    return Array.from(pending.values()).filter(
      ({ scope: prior }) => prior.actor === scope.actor && prior.project === scope.project && prior.role === scope.role,
    );
  }

  function retry(scope, operation) {
    if (!current(scope) || !retries(scope).includes(operation)) throw new Error(stale);
    return transmit(scope, operation);
  }

  return { capture, current, reset, read, issue, settle, retries, retry };
}

export function mountMaterialCustody(sb, root, getContext, onChanged) {
  const custody = createMaterialCustody(sb, getContext);
  const doc = root.ownerDocument;
  const ui = localizedUi(doc, 'materialCustody');
  let revision = 0;
  let draftScope;
  const settlements = new Map();
  const settlementKey = (issue, kind) => JSON.stringify([issue,kind]);
  function clearWhenConfirmed(issue, kind, submitted) {
    const key = settlementKey(issue,kind);
    const prior = settlements.get(key);
    return () => {
      if (prior && settlements.get(key) === prior && Number(prior.value) === Number(submitted)) settlements.delete(key);
    };
  }
  const make = (tag, text) => {
    const node = doc.createElement(tag);
    if (text) node.textContent = text;
    return node;
  };
  const caption = (tag, key, parameters) => {
    const node = make(tag);
    ui.text(node, key, parameters);
    return node;
  };
  const heading = caption('h3', 'title');
  const status = make('p');
  status.setAttribute('role', 'status');
  function showError(error, fallback) {
    const key = ['stale', 'invalid', 'unconfirmed', 'selectBoth', 'required', 'mismatch', 'invalidPrice', 'unavailable']
      .find(name => translateAppText('uk', 'materialCustody.' + name) === error?.message);
    if (key || !error?.message) ui.text(status, key || fallback);
    else ui.plain(status, error.message);
  }
  const actions = make('div');
  const retryList = make('div');
  root.append(heading, status, retryList, actions);

  const field = (parent, name, text, control = make('input')) => {
    const label = make('label');
    label.append(caption('span', text));
    control.name = name;
    control.required = true;
    label.append(control);
    parent.append(label);
    return control;
  };
  const quantity = parent => Object.assign(field(parent, 'quantity', 'quantity'),
    { type: 'number', min: '0.001', max: '1000000000', step: '0.001' });
  const select = (parent, name, label, options) => {
    const node = field(parent, name, label, make('select'));
    const first = caption('option', 'choose');
    first.value = '';
    node.append(first);
    for (const [id, title] of options) {
      const option = make('option', title);
      option.value = id;
      node.append(option);
    }
    return node;
  };

  function showRetries(scope, invoke) {
    retryList.replaceChildren();
    for (const pending of custody.retries(scope)) {
      const { p_material_name, p_kind, p_quantity, p_issue_id } = pending.payload;
      const issue = pending.name === 'sbuild_issue_material_to_worker';
      const key = issue ? 'retryIssue' : p_kind === 'return' ? 'retryReturn' : 'retryUse';
      const button = caption('button', key, { name: issue ? p_material_name : p_issue_id, quantity: p_quantity });
      button.type = 'button';
      button.onclick = () => invoke(() => custody.retry(scope, pending),
        p_issue_id ? clearWhenConfirmed(p_issue_id,p_kind,p_quantity) : undefined);
      retryList.append(button);
    }
  }

  async function refresh(message = '') {
    const ticket = ++revision;
    const scope = custody.capture();
    const next = JSON.stringify([scope.actor,scope.role,scope.project]);
    if (next !== draftScope) settlements.clear();
    draftScope = next;
    const valid = () => revision === ticket && custody.current(scope);
    let busy = false;
    const invoke = async (save, onConfirmed) => {
      if (busy || !valid()) return;
      busy = true;
      actions.inert = true;
      retryList.inert = true;
      ui.text(status, 'saving');
      try {
        await save();
        onConfirmed?.();
      } catch (error) {
        if (valid()) {
          showError(error, 'saveError');
          showRetries(scope, invoke);
        }
        return;
      } finally {
        busy = false;
        if (valid()) actions.inert = retryList.inert = false;
      }
      if (!valid()) return;
      void refresh('saved');
      onChanged?.();
    };
    actions.replaceChildren();
    actions.inert = retryList.inert = false;
    root.hidden = !(scope.actor && scope.project);
    retryList.replaceChildren();
    if (root.hidden) ui.clear(status);
    else ui.text(status, 'loading');
    if (root.hidden) return;
    showRetries(scope, invoke);
    try {
      const view = await custody.read(scope);
      if (!valid()) return;
      if (message === 'saved') ui.text(status, 'saved');
      else ui.plain(status, message);
      if (scope.manager) {
        const form = make('form');
        const controls = make('fieldset');
        controls.append(caption('legend', 'issue'));
        select(controls, 'worker', 'worker', view.workers.map(worker => [worker.user_id, worker.full_name]));
        const zone = select(controls, 'zone', 'zone', view.zones.map(zone => [zone.id, zone.name]));
        const material = field(controls, 'material', 'material');
        const unit = field(controls, 'unit', 'unit');
        quantity(controls);
        const requests = scope.requests || [];
        if (requests.length) {
          const requestSelect = select(controls, 'request', 'request', requests.map(request =>
            [request.id, request.material_name + ' · ' + request.work_type]));
          requestSelect.required = false;
          ui.text(requestSelect.options[0], 'none');
          requestSelect.onchange = () => {
            const request = requests.find(row => row.id === requestSelect.value);
            if (!request) return;
            zone.value = request.zone_id;
            material.value = request.material_name;
            unit.value = request.unit;
          };
        }
        for (const [name, label] of [['purchase', 'purchase'], ['customer', 'customer']]) {
          Object.assign(field(controls, name, label), { type: 'number', min: '0', max: '1000000000', step: '0.01', required: false });
        }
        controls.disabled = !view.workers.length || !view.zones.length;
        controls.append(caption('button', 'submit'));
        form.append(controls);
        form.onsubmit = event => {
          event.preventDefault();
          void invoke(() => custody.issue(view, Object.fromEntries(new FormData(form))));
        };
        actions.append(form);
      }
      const format = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 3 });
      const workers = new Map(view.workers.map(worker => [worker.user_id, worker.full_name]));
      const zones = new Map(view.zones.map(zone => [zone.id, zone.name]));
      const open = view.issues.filter(row => Number(row.quantity) > Number(row.settled_quantity));
      if (!open.length) actions.append(caption('p', 'empty'));
      for (const row of open) {
        const line = make('div');
        const remainder = Number(row.quantity) - Number(row.settled_quantity);
        line.append(make('p', [row.material_name, format.format(remainder) + ' ' + row.unit,
          workers.get(row.worker_id), zones.get(row.zone_id)].filter(Boolean).join(' · ')));
        const kinds = [];
        if (row.worker_id === scope.actor) kinds.push(['consume', 'consume']);
        if (scope.manager) kinds.push(['return', 'return']);
        for (const [kind, label] of kinds) {
          const form = make('form');
          const input = quantity(form);
          const key = settlementKey(row.movement_id,kind);
          input.max = remainder.toFixed(3);
          input.value = settlements.get(key)?.value ?? '';
          input.addEventListener('input', () => {
            if (!valid()) return;
            if (input.value) settlements.set(key,{value:input.value});
            else settlements.delete(key);
          });
          form.append(caption('button', label));
          form.onsubmit = event => {
            event.preventDefault();
            const submitted = input.value;
            void invoke(() => custody.settle(view, row.movement_id, kind, submitted),
              clearWhenConfirmed(row.movement_id,kind,submitted));
          };
          line.append(form);
        }
        actions.append(line);
      }
    } catch (error) {
      if (valid()) showError(error, 'readError');
    }
  }

  function reset() {
    settlements.clear();
    draftScope = undefined;
    custody.reset();
    revision++;
    actions.replaceChildren();
    retryList.replaceChildren();
    ui.clear(status);
    root.hidden = true;
  }

  root.hidden = true;
  return { refresh, reset };
}
