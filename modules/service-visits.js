import { mountUrgentServiceRequest } from './urgent-service-requests.js';
import { mountServiceNightIntervals } from './service-night-intervals.js';
import { mountServiceVisitRates } from './service-visit-rates.js';

const visitStatuses = {
  scheduled: 'Заплановано',
  completed: 'Виконано',
  cancelled: 'Скасовано'
};

export function mountServiceVisits({ sb, panel, getState }) {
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
  const pendingVisits = new Map();

  function reset() {
    sequence++;
    current = null;
    urgent.setScope(null);
    enable.classList.add('hidden');
    form.classList.add('hidden');
    list.replaceChildren();
    feedback.textContent = '';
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
    feedback.textContent = 'Завантаження…';
    const categories = await sb.from('sbuild_service_projects').select('project_id');
    if (!active()) return;
    if (categories.error) {
      clearSections();
      project.replaceChildren();
      feedback.textContent = 'Сервісні об’єкти недоступні.';
      return;
    }
    const enabled = new Set((categories.data ?? []).map(row => row.project_id));
    const all = filter.value === 'all';
    const choices = projects.filter(item => all || enabled.has(item.id));
    const previous = project.value;
    project.replaceChildren(...choices.map(item =>
      new Option(item.name + (enabled.has(item.id) ? ' · Сервіс' : ''), item.id)
    ));
    if (choices.some(item => item.id === previous)) project.value = previous;
    const projectId = project.value;
    if (!projectId) {
      clearSections();
      feedback.textContent = 'Немає доступних сервісних об’єктів.';
      return;
    }
    if (!enabled.has(projectId)) {
      clearSections();
      current = { actor, projectId };
      enable.classList.toggle('hidden', profile.role !== 'owner');
      feedback.textContent = 'Для цього об’єкта сервісне обслуговування ще не ввімкнено.';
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
      feedback.textContent = 'Не вдалося завантажити сервісні виїзди.';
      return;
    }
    const specialists = new Map((roster.data ?? []).map(item => [item.user_id, item.full_name]));
    current = { actor, projectId };
    form.classList.toggle('hidden', !manager);
    form.elements.specialist.replaceChildren(new Option('Оберіть спеціаліста', ''),
      ...Array.from(specialists, ([id, name]) => new Option(name, id)));
    for (const visit of visits.data ?? []) {
      const card = document.createElement('article');
      card.className = 'item';
      const text = document.createElement('p');
      text.textContent = [visit.title, visit.scheduled_on, specialists.get(visit.specialist_id),
        visitStatuses[visit.status]].filter(Boolean).join(' · ');
      card.append(text);
      if (manager && visit.status === 'scheduled') {
        for (const [status, caption] of [['completed', 'Позначити виконаним'], ['cancelled', 'Скасувати виїзд']]) {
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = caption;
          button.onclick = () => write(button, 'sbuild_close_service_visit', {
            p_visit_id: visit.id, p_status: status
          });
          card.append(button);
        }
      }
      list.append(card);
    }
    feedback.textContent = visits.data?.length ? '' : 'На цьому об’єкті виїздів ще немає.';
    await Promise.all(sections.map(async ({ panel, controller }) => {
      await controller.setScope({ actor, profile, projectId, enabled: true });
      if (active() && panel.open) await controller.refresh();
    }));
  }

  const refresh = () => load().catch(() => {
    feedback.textContent = 'Не вдалося завантажити сервісні об’єкти.';
  });

  async function write(button, rpc, params, onSuccess) {
    const context = current;
    if (!context || context.projectId !== project.value || context.actor !== getState().user?.id) return;
    button.disabled = true;
    try {
      const { error } = await sb.rpc(rpc, params);
      if (current !== context) return;
      if (error) {
        feedback.textContent = 'Не вдалося зберегти сервісну операцію. Спробуйте ще раз.';
        return;
      }
      onSuccess?.();
      await refresh();
    } catch {
      if (current === context) feedback.textContent = 'Зв’язок перервано. Повторіть операцію.';
    } finally {
      button.disabled = false;
    }
  }

  enable.onclick = () => write(enable, 'sbuild_enable_service_project', { p_project_id: project.value });
  form.onsubmit = event => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(form));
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
      form.reset();
    });
  };
  const changeSelection = () => {
    for (const { controller } of sections) controller.suspend();
    form.reset();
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
      form.reset();
      project.replaceChildren();
      panel.open = false;
      reset();
    }
  };
}
