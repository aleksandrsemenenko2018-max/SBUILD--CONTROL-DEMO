import { localizedUi } from './app-language.js';
import { mountMaterialOverrun } from './material-overrun-ui.js';
import { mountProcurementPlan } from './procurement-plan.js';
import { mountMaterialShipments } from './material-shipment-ui.js';
const requestColumns = 'request_id,manager_id,approved_by,assigned_at,acknowledged_at,request:sbuild_material_requests(material_name,quantity,unit,status)';
const roles = ['owner', 'foreman'];
// Only errors created by this module carry a UI key; backend error text is not shown.
class RoutingError extends Error {
  constructor(key, message) { super(message); this.key = key; }
}
const scopeError = 'Об’єкт або обліковий запис змінився.';

export function createProcurementRouting(sb, getContext) {
  let generation = 0;
  const capture = () => ({ ...getContext(), generation });
  const current = scope => {
    const next = getContext();
    return scope.generation === generation && scope.actor === next.actor &&
      scope.project === next.project && scope.role === next.role;
  };
  const allowed = scope => Boolean(scope.actor && scope.project && roles.includes(scope.role));
  const requireScope = scope => {
    if (!current(scope) || !allowed(scope)) throw new RoutingError('scopeChanged', scopeError);
  };

  async function read(scope) {
    requireScope(scope);
    const owner = scope.role === 'owner';
    const assignments = sb.from('sbuild_material_request_assignments').select(requestColumns)
      .eq('project_id', scope.project);
    const [route, roster, list] = await Promise.all([
      owner ? sb.from('sbuild_material_request_routes').select('manager_id,configured_at')
        .eq('project_id', scope.project).maybeSingle() : { data: null },
      owner ? sb.rpc('sbuild_material_request_manager_roster', { p_project_id: scope.project }) : { data: [] },
      (owner ? assignments : assignments.eq('manager_id', scope.actor))
        .order('acknowledged_at', { ascending: true, nullsFirst: true })
        .order('assigned_at', { ascending: false }),
    ]);
    requireScope(scope);
    for (const result of [route, roster, list]) if (result.error) throw result.error;
    const candidates = new Map();
    if (owner) candidates.set(scope.actor, 'Я · власник об’єкта');
    for (const row of roster.data ?? []) {
      if (!candidates.has(row.user_id)) candidates.set(row.user_id, row.full_name);
    }
    return { scope, route: route.data, candidates, assignments: list.data ?? [] };
  }

  async function save(view, manager) {
    requireScope(view.scope);
    if (view.scope.role !== 'owner' || (manager !== null && !view.candidates.has(manager))) {
      throw new RoutingError('invalidRecipient', 'Оберіть відповідального з доступного списку цього об’єкта.');
    }
    const result = await sb.rpc('sbuild_set_material_request_manager', {
      p_project_id: view.scope.project, p_manager_id: manager,
    });
    requireScope(view.scope);
    if (result.error) throw result.error;
    if (result.data !== true) throw new RoutingError('settingsUnconfirmed', 'Налаштування маршруту не підтверджено.');
  }

  async function manuallyAssign(view, request, manager) {
    requireScope(view.scope);
    if (view.scope.role !== 'owner' || !view.candidates.has(manager)) {
      throw new RoutingError('invalidRecipient', 'Оберіть відповідального з доступного списку цього об’єкта.');
    }
    const result = await sb.rpc('sbuild_manually_assign_material_request', {
      p_project_id: view.scope.project, p_request_id: request, p_manager_id: manager,
    });
    requireScope(view.scope);
    if (result.error) throw result.error;
    if (result.data !== true) throw new RoutingError('handoffUnconfirmed', 'Передачу заявки не підтверджено.');
  }

  async function acknowledge(view, request) {
    requireScope(view.scope);
    if (!view.assignments.some(row => row.request_id === request &&
      row.manager_id === view.scope.actor && row.acknowledged_at == null)) {
      throw new RoutingError('notRecipient', 'Підтвердити заявку може лише призначений відповідальний.');
    }
    const result = await sb.rpc('sbuild_acknowledge_material_request_assignment', { p_request_id: request });
    requireScope(view.scope);
    if (result.error) throw result.error;
    if (result.data !== true) throw new RoutingError('ackUnconfirmed', 'Підтвердження заявки не отримано.');
  }

  return { capture, current, allowed, read, save, manuallyAssign, acknowledge, reset: () => { generation++; } };
}

export function mountProcurementRouting(sb, root, getContext) {
  const routing = createProcurementRouting(sb, getContext);
  const doc = root.ownerDocument;
  const ui = localizedUi(doc, 'procurementRouting');
  const make = (tag, label) => {
    const node = doc.createElement(tag);
    if (label) node.textContent = label;
    return node;
  };
  const translated = (tag, key, params) => { const node = make(tag); ui.text(node, key, params); return node; };
  const renderTime = value => new Date(value).toLocaleString(({en:'en-GB',ru:'ru-RU'})[doc.documentElement.lang] ?? 'uk-UA');
  const status = make('p');
  status.setAttribute('role', 'status');
  const controls = make('div');
  root.append(translated('h3', 'title'), status, controls);
  let refreshNumber = 0;

  async function refresh(message = '') {
    const ticket = ++refreshNumber;
    const scope = routing.capture();
    const valid = () => ticket === refreshNumber && routing.current(scope);
    controls.replaceChildren();
    controls.inert = false;
    root.hidden = !routing.allowed(scope);
    if (root.hidden) ui.clear(status); else ui.text(status, 'loading');
    if (root.hidden) return;

    async function submit(operation, success) {
      if (!valid() || controls.inert) return;
      controls.inert = true;
      ui.text(status, 'saving');
      try {
        await operation();
        if (valid()) await refresh(success);
      } catch (error) {
        if (valid()) ui.text(status, error instanceof RoutingError ? error.key : 'saveFailed');
      } finally {
        if (valid()) controls.inert = false;
      }
    }

    try {
      const view = await routing.read(scope);
      if (!valid()) return;
      if (message) ui.text(status, message); else ui.clear(status);
      if (scope.role === 'owner') {
        const form = make('form');
        const label = make('label');
        label.append(translated('span', 'manager'));
        const select = make('select');
        const option = (name, value) => {
          const node = make('option', name);
          node.value = value;
          select.append(node);
          return node;
        };
        ui.text(option('', ''), 'noAuto');
        for (const [id, name] of view.candidates) {
          const entry = option(id === scope.actor ? '' : name, id);
          if (id === scope.actor) ui.text(entry, 'ownerSelf');
        }
        const currentManager = view.route?.manager_id;
        const save = translated('button', 'save');
        if (currentManager && !view.candidates.has(currentManager)) {
          const unavailable = option('', currentManager);
          ui.text(unavailable, 'missingManager');
          unavailable.disabled = true;
          save.disabled = true;
        }
        select.value = currentManager ?? '';
        select.onchange = () => { save.disabled = false; };
        label.append(select);
        form.append(label, save);
        form.onsubmit = event => {
          event.preventDefault();
          void submit(() => routing.save(view, select.value || null), 'saved');
        };
        controls.append(form);
      }
      if (!view.assignments.length) controls.append(translated('p', 'empty'));
      const refreshPlan = mountProcurementPlan(sb, controls, {
        project: scope.project, assignments: view.assignments, showUnassigned: scope.role === 'owner', isCurrent: valid,
        manualAssignment: scope.role === 'owner' ? {
          candidates: view.candidates,
          submit: (request, manager) => submit(() => routing.manuallyAssign(view, request, manager), 'assigned'),
        } : null,
      });
      for (const row of view.assignments) {
        const line = make('div');
        const request = row.request;
        const title = request ? [request.material_name, request.quantity + ' ' + request.unit].join(' · ') : row.request_id;
        const recipient = row.manager_id === scope.actor
          ? translated('span', scope.role === 'owner' ? 'ownerSelf' : 'you')
          : make('span', view.candidates.get(row.manager_id) ?? row.manager_id);
        const summary = make('p', title + ' · ');
        summary.append(recipient, doc.createTextNode(' · '),
          translated('span', 'handedOff', () => ({ date:renderTime(row.assigned_at) })));
        line.append(summary);
        if (row.acknowledged_at) {
          line.append(translated('p', 'accepted', () => ({ date:renderTime(row.acknowledged_at) })));
        } else if (row.manager_id === scope.actor) {
          const button = translated('button', 'acknowledge');
          button.type = 'button';
          button.onclick = () => submit(() => routing.acknowledge(view, row.request_id), 'acknowledged');
          line.append(button);
        } else {
          line.append(translated('p', 'pending'));
        }
        if (request && ['approved', 'ordered', 'delivered'].includes(request.status)) {
          mountMaterialShipments(sb, line, { request: row.request_id, project: scope.project,
            canManage: scope.role === 'owner' || row.manager_id === scope.actor, isCurrent: valid, onChange: refreshPlan });
          mountMaterialOverrun(sb, line, { project: scope.project, request: row.request_id,
            actor: scope.actor, owner: scope.role === 'owner', mayPropose: scope.role !== 'owner' &&
              row.manager_id === scope.actor, isCurrent: valid });
        }
        controls.append(line);
      }
    } catch (error) {
      if (valid()) ui.text(status, error instanceof RoutingError ? error.key : 'loadFailed');
    }
  }

  function reset() {
    routing.reset();
    refreshNumber++;
    controls.replaceChildren();
    ui.clear(status);
    root.hidden = true;
  }

  root.hidden = true;
  return { refresh, reset };
}
