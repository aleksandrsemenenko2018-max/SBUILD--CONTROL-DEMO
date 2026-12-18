import { mountUrgentServiceRequest } from './urgent-service-requests.js';
import { mountServiceNightIntervals } from './service-night-intervals.js';
import { mountServiceVisitRates } from './service-visit-rates.js';

import {getAppLanguage,translateAppText} from './app-language.js';

const visitStatuses=new Set(['scheduled','completed','cancelled']);

export function mountServiceVisits({ sb, panel, getState }) {
  const language = getAppLanguage(panel.ownerDocument);
  const label=(node,key,parameters)=>{
    const token='serviceVisits.'+key;
    if(language)language.setText(node,token,parameters);else node.textContent=translateAppText('uk',token,parameters);
    return node;
  };
  const clear=node=>language?language.setPlainText(node,''):(node.textContent='');
  const filter = panel.querySelector('[name="service_filter"]');
  const project = panel.querySelector('[name="service_project"]');
  const enable = panel.querySelector('[data-service-enable]');
  const form = panel.querySelector('form');
  const list = panel.querySelector('[data-service-visits]');
  const feedback = panel.querySelector('[data-service-status]');
  const urgent = mountUrgentServiceRequest({ sb, panel: panel.querySelector('#sbuildUrgentServiceRequest'), getState });
  const sections = [
    { panel: panel.querySelector('[data-service-visit-rates]'), mount: options => mountServiceVisitRates({
      ...options,
      async getDefaultCurrency(projectId) {
        const { data, error } = await sb.rpc('sbuild_project_currency', { p_project_id: projectId }, { get: true });
        return error ? null : data?.[0]?.currency;
      }
    }) },
    { panel: panel.querySelector('[data-service-night-intervals]'), mount: mountServiceNightIntervals }
  ].map(({ panel, mount }) => ({ panel, controller: mount({ sb, panel }) }));
  const clearSections = () => {
    for (const { controller } of sections) void controller.setScope(null);
  };
  let sequence = 0;
  let current;
  let rosterScope;
  let draftRevision=0;
  form.addEventListener('input',()=>{draftRevision++;});
  const pendingVisits = new Map();
  const closingVisits = new Map();
  const closeKey = (actor, projectId, visitId) => JSON.stringify([actor, projectId, visitId]);

  function reset() {
    sequence++;
    current = null;
    urgent.setScope(null);
    enable.classList.add('hidden');
    form.classList.add('hidden');
    list.replaceChildren();
    clear(feedback);
  }

  async function load() {
    reset();
    const request = sequence;
    const { user, profile, projects } = getState();
    if (!user || !profile?.active) {
      clearSections();
      return;
    }
    const actor = user.id;
    const active = () => request === sequence && getState().user?.id === actor;
    label(feedback,'loading');
    const categories = await sb.from('sbuild_service_projects').select('project_id');
    if (!active()) return;
    if (categories.error) {
      clearSections();
      project.replaceChildren();
      label(feedback,'projectsUnavailable');
      return;
    }
    const enabled = new Set((categories.data ?? []).map(row => row.project_id));
    const all = filter.value === 'all';
    const choices = projects.filter(item => all || enabled.has(item.id));
    const previous = project.value;
    project.replaceChildren(...choices.map(item => enabled.has(item.id)
      ?label(new Option('',item.id),'tag',{name:item.name}):new Option(item.name,item.id)));
    if (choices.some(item => item.id === previous)) project.value = previous;
    const projectId = project.value;
    if (!projectId) {
      clearSections();
      label(feedback,'none');
      return;
    }
    if (!enabled.has(projectId)) {
      clearSections();
      current = { actor, projectId };
      enable.classList.toggle('hidden', profile.role !== 'owner');
      label(feedback,'notEnabled');
      return;
    }
    urgent.setScope({ actor, projectId });
    const manager = ['owner', 'foreman'].includes(profile.role);
    const [visits, roster] = await Promise.all([
      sb.from('sbuild_service_visits').select('id,title,specialist_id,scheduled_on,status')
        .eq('project_id', projectId).order('scheduled_on', { ascending: false }).limit(100),
      manager ? sb.rpc('sbuild_work_assignment_roster', { p_project_id: projectId }) : { data: [] }
    ]);
    if (!active()) return;
    if (visits.error || roster.error) {
      clearSections();
      label(feedback,'loadVisits');
      return;
    }
    const specialists = new Map((roster.data ?? []).map(item => [item.user_id, item.full_name]));
    current = { actor, projectId };
    form.classList.toggle('hidden', !manager);
    const specialist = form.elements.specialist;
    const nextRosterScope = manager ? JSON.stringify([actor,profile.role,projectId]) : null;
    const previousSpecialist = nextRosterScope && nextRosterScope === rosterScope ? specialist.value : '';
    specialist.replaceChildren(label(new Option('',''),'chooseSpecialist'),
      ...Array.from(specialists, ([id, name]) => new Option(name, id)));
    if (specialists.has(previousSpecialist)) specialist.value = previousSpecialist;
    rosterScope = nextRosterScope;
    for (const visit of visits.data ?? []) {
      const card = document.createElement('article');
      card.className = 'item';
      const text = document.createElement('p');
      text.textContent = [visit.title, visit.scheduled_on, specialists.get(visit.specialist_id)].filter(Boolean).join(' · ');
      if(visitStatuses.has(visit.status))text.append(' · ',label(document.createElement('span'),visit.status));
      card.append(text);
      if (manager && visit.status === 'scheduled') {
        for (const [status, caption] of [['completed', 'markCompleted'], ['cancelled', 'cancelVisit']]) {
          const button = document.createElement('button');
          button.type = 'button';
          label(button,caption);
          button.dataset.serviceCloseKey = closeKey(actor, projectId, visit.id);
          button.disabled = closingVisits.has(button.dataset.serviceCloseKey);
          button.onclick = () => closeVisit(visit.id, status);
          card.append(button);
        }
      }
      list.append(card);
    }
    visits.data?.length?clear(feedback):label(feedback,'empty');
    await Promise.all(sections.map(async ({ panel, controller }) => {
      await controller.setScope({ actor, profile, projectId, enabled: true });
      if (active() && panel.open) await controller.refresh();
    }));
  }

  function refresh() {
    const actor = getState().user?.id;
    const completion = load();
    const request = sequence;
    return completion.catch(() => {
      if (request === sequence && getState().user?.id === actor) label(feedback,'loadProjects');
    });
  }

  async function closeVisit(visitId, status) {
    const context = current;
    if (!context) return;
    const { actor, projectId } = context;
    const key = closeKey(actor, projectId, visitId);
    const active = () => {
      const { user, profile } = getState();
      return panel.open && user?.id === actor && project.value === projectId &&
        profile?.active && ['owner','foreman'].includes(profile.role);
    };
    if (!active() || closingVisits.has(key)) return;

    const operation = {};
    closingVisits.set(key, operation);
    const syncButtons = () => {
      for (const button of list.querySelectorAll('[data-service-close-key]')) {
        if (button.dataset.serviceCloseKey === key) button.disabled = closingVisits.has(key);
      }
    };
    syncButtons();
    try {
      const { data, error } = await sb.rpc('sbuild_close_service_visit', {
        p_visit_id: visitId, p_status: status
      });
      if (closingVisits.get(key) !== operation || !active()) return;
      if (error || data !== visitId) { label(feedback,'writeFailure'); return; }
      // An independent visit can have refreshed the board while this RPC ran.
      await refresh();
    } catch {
      if (closingVisits.get(key) === operation && active()) label(feedback,'interrupted');
    } finally {
      if (closingVisits.get(key) === operation) {
        closingVisits.delete(key);
        syncButtons();
      }
    }
  }

  async function write(button, rpc, params, onSuccess) {
    const context = current;
    if (!context || context.projectId !== project.value || context.actor !== getState().user?.id) return;
    button.disabled = true;
    try {
      const expected = params.p_visit_id ?? params.p_project_id;
      const { data, error } = await sb.rpc(rpc, params);
      if (current !== context) return;
      if (error || !expected || data !== expected) {
        label(feedback,'writeFailure');
        return;
      }
      onSuccess?.();
      await refresh();
    } catch {
      if (current === context) label(feedback,'interrupted');
    } finally {
      button.disabled = false;
    }
  }

  enable.onclick = () => write(enable, 'sbuild_enable_service_project', { p_project_id: project.value });
  form.onsubmit = event => {
    event.preventDefault();
    const revision = draftRevision;
    const submitted = new FormData(form);
    const fingerprint = JSON.stringify([...submitted]);
    const values = Object.fromEntries(submitted);
    const params = {
      p_project_id: project.value, p_specialist_id: values.specialist,
      p_title: values.title.trim(), p_scheduled_on: values.date
    };
    const key = JSON.stringify([getState().user?.id, params]);
    if (!pendingVisits.has(key)) pendingVisits.set(key, crypto.randomUUID());
    void write(form.querySelector('button'), 'sbuild_schedule_service_visit', {
      ...params, p_visit_id: pendingVisits.get(key)
    }, () => {
      pendingVisits.delete(key);
      if (draftRevision === revision && JSON.stringify([...new FormData(form)]) === fingerprint) form.reset();
    });
  };
  const changeSelection = () => {
    for (const { controller } of sections) controller.suspend();
    form.reset();
    rosterScope = undefined;
    void refresh();
  };
  filter.onchange = project.onchange = changeSelection;
  const refreshOpenPanel = () => { if (panel.open) void refresh(); };
  panel.addEventListener('toggle', refreshOpenPanel);
  document.addEventListener('sbuild:projects-loaded', refreshOpenPanel);
  return {
    reset() {
      clearSections();
      urgent.reset();
      pendingVisits.clear();
      closingVisits.clear();
      rosterScope = undefined;
      form.reset();
      project.replaceChildren();
      panel.open = false;
      reset();
    }
  };
}
