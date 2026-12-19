import { getAppLanguage, mountAppLanguage } from './app-language.js';

const managers = new Set(['owner', 'foreman']);
const applicants = new Set(['worker', 'brigadier']);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function node(tag, label) {
  const element = document.createElement(tag);
  if (label) element.textContent = label;
  return element;
}

export function mountOpenJobs({ sb, panel }) {
  const i18n = getAppLanguage(panel.ownerDocument) ?? mountAppLanguage({ document: panel.ownerDocument });
  const put = (element,key,parameters) => { i18n.setText(element,'openJobUi.'+key,parameters); return element; };
  const text = (tag,key,parameters) => put(node(tag),key,parameters);
  panel.innerHTML = `
    <summary data-i18n="openJobUi.title"></summary>
    <form hidden>
      <label><span data-i18n="openJobUi.zone"></span> <select name="zone" required></select></label>
      <label><span data-i18n="openJobUi.jobTitle"></span> <input name="title" maxlength="150" required></label>
      <label><span data-i18n="openJobUi.instructions"></span> <textarea name="instruction" maxlength="4000" required></textarea></label>
      <label><span data-i18n="openJobUi.due"></span> <input name="due" type="date"></label>
      <button type="submit" data-i18n="openJobUi.publish"></button>
    </form>
    <div data-open-job-list></div>
    <p role="status"></p>`;
  i18n.render();
  const form = panel.querySelector('form');
  const list = panel.querySelector('[data-open-job-list]');
  const status = panel.querySelector('[role="status"]');
  const pending = new Map();
  const zones = new Set();
  let scope = null;
  let version = 0;

  function renderListing(listing, interests, roster, active) {
    const card = node('article');
    card.className = 'item';
    card.append(node('h4', listing.title));
    card.append(node('p', listing.instruction_text));
    if (listing.due_on) card.append(text('p','dueOn',{date:listing.due_on}));
    if (listing.assignment_id) {
      const assignee = roster.get(listing.selected_worker_id);
      card.append(active.manager && assignee ? text('p','assignedTo',{name:assignee}) :
        text('p',active.manager ? 'awarded' : 'assignedToYou'));
      return card;
    }
    if (!active.manager) {
      if (interests.some(interest => interest.worker_id === active.actor)) {
        card.append(text('p','interest'));
      } else {
        const respond = text('button','respond');
        respond.type = 'button';
        respond.onclick = () => void write(respond, 'sbuild_express_open_job_interest', {
          p_listing_id: listing.id
        }, 'interest');
        card.append(respond);
      }
      return card;
    }

    const interested = interests.filter(interest => roster.has(interest.worker_id));
    if (!interested.length) {
      card.append(text('p','noInterest'));
      return card;
    }
    const label = node('label');
    const selector = node('select');
    selector.append(put(new Option('', ''),'chooseWorker'), ...interested.map(interest =>
      new Option(roster.get(interest.worker_id), interest.worker_id)));
    label.append(text('span','applicant'),' ',selector);
    const award = text('button','assign');
    award.type = 'button';
    award.disabled = true;
    selector.onchange = () => { award.disabled = !selector.value; };
    award.onclick = () => {
      if (!selector.value) return;
      selector.disabled = true;
      void write(award, 'sbuild_award_open_job', {
        p_listing_id: listing.id, p_worker_id: selector.value
      }, 'assignSuccess').finally(() => { selector.disabled = false; });
    };
    card.append(label, award);
    return card;
  }

  async function refresh() {
    const request = ++version;
    const active = scope;
    const previousZone = form.elements.zone.value;
    zones.clear();
    form.hidden = true;
    form.elements.zone.replaceChildren();
    list.replaceChildren();
    i18n.setPlainText(status,'');
    if (!active || !panel.open) return false;
    put(status,'loading');
    try {
      const [offers, zoneResult, rosterResult] = await Promise.all([
        sb.from('sbuild_open_job_listings').select('id,zone_id,title,instruction_text,due_on,assignment_id,selected_worker_id')
          .eq('project_id', active.projectId).order('published_at', { ascending: false }).order('id').limit(50),
        active.manager ? sb.from('sbuild_zones').select('id,name').eq('project_id', active.projectId).order('name') : { data: [] },
        active.manager ? sb.rpc('sbuild_work_assignment_roster', { p_project_id: active.projectId }) : { data: [] }
      ]);
      if (request !== version) return false;
      if (offers.error || zoneResult.error || rosterResult.error) throw Error('Offer scope unavailable');
      const listings = offers.data ?? [];
      const roster = new Map((rosterResult.data ?? []).map(member => [member.user_id, member.full_name]));
      let interests = [];
      if (listings.length) {
        let query = sb.from('sbuild_open_job_interests').select('listing_id,worker_id')
          .in('listing_id', listings.map(listing => listing.id));
        if (!active.manager) query = query.eq('worker_id', active.actor);
        const result = await query;
        if (request !== version) return false;
        if (result.error) throw result.error;
        interests = result.data ?? [];
      }
      const byListing = new Map();
      for (const interest of interests) {
        const entries = byListing.get(interest.listing_id) ?? [];
        entries.push(interest);
        byListing.set(interest.listing_id, entries);
      }
      const availableZones = zoneResult.data ?? [];
      for (const zone of availableZones) zones.add(zone.id);
      form.elements.zone.replaceChildren(put(new Option('', ''),'chooseZone'),
        ...availableZones.map(zone => new Option(zone.name, zone.id)));
      if (zones.has(previousZone)) form.elements.zone.value = previousZone;
      form.hidden = !active.manager;
      list.replaceChildren(...listings.map(listing => renderListing(listing, byListing.get(listing.id) ?? [], roster, active)));
      if (listings.length) i18n.setPlainText(status,'');
      else put(status,'empty');
      return true;
    } catch {
      if (request === version) put(status,'loadFailed');
      return false;
    }
  }

  async function write(button, rpc, payload, success, ticket) {
    const active = scope;
    const request = version;
    if (!active || !panel.open || button.disabled) return;
    button.disabled = true;
    try {
      const { data, error } = await sb.rpc(rpc, payload);
      if (!error && ticket) pending.delete(ticket);
      if (request !== version || scope !== active) return;
      if (error) throw error;
      if (rpc === 'sbuild_award_open_job') {
        if (typeof data !== 'string' || !uuid.test(data)) throw Error('Missing assignment ID');
        panel.dispatchEvent(new CustomEvent('sbuild:open-job-awarded', {
          bubbles: true, detail: { projectId: active.projectId, listingId: payload.p_listing_id, assignmentId: data }
        }));
      }
      if (ticket) form.reset();
      const refreshed = await refresh();
      if (refreshed && scope === active) put(status,success);
    } catch {
      if (request === version && scope === active) put(status,'unconfirmed');
    } finally {
      button.disabled = false;
    }
  }

  form.onsubmit = event => {
    event.preventDefault();
    const active = scope;
    const values = form.elements;
    const p_zone_id = values.zone.value;
    const p_title = values.title.value.trim();
    const p_instruction_text = values.instruction.value.trim();
    if (!active?.manager || form.hidden || !zones.has(p_zone_id) || !p_title || !p_instruction_text) return;
    const payload = {
      p_project_id: active.projectId, p_zone_id, p_title, p_instruction_text, p_due_on: values.due.value || null
    };
    const ticket = JSON.stringify([active.actor, payload]);
    if (!pending.has(ticket)) pending.set(ticket, crypto.randomUUID());
    void write(form.querySelector('button'), 'sbuild_publish_open_job', {
      ...payload, p_listing_id: pending.get(ticket)
    }, 'published', ticket);
  };

  panel.hidden = true;
  panel.addEventListener('toggle', () => void refresh());
  return {
    async setScope(next) {
      const role = next?.profile?.role;
      const manager = managers.has(role);
      const visible = next?.profile?.active && next.actor && next.projectId && (manager || applicants.has(role));
      if (visible && scope?.actor === next.actor && scope.projectId === next.projectId && scope.manager === manager) return;
      if (!visible || scope?.actor !== next.actor || scope?.manager !== manager) pending.clear();
      scope = visible ? { actor: next.actor, projectId: next.projectId, manager } : null;
      panel.hidden = !scope;
      if (!scope) panel.open = false;
      form.reset();
      await refresh();
    },
    refresh
  };
}
