import { todayInKyiv } from './timekeeping-payroll.js';

function mondayBeforeToday() {
  const date = new Date(todayInKyiv() + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7) - 7);
  return date.toISOString().slice(0, 10);
}

const money = new Intl.NumberFormat('uk-UA', { style: 'currency', currency: 'UAH' });

export function allocationKopecks(text) {
  if (!text.trim()) return 0;
  const match = /^(\d{1,12})(?:[.,](\d{1,2}))?$/.exec(text.trim());
  if (!match) throw new Error('Введіть суму гривень із максимум двома десятковими знаками.');
  return Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'));
}

export function mountBrigadePay({ sb, panel, getState }) {
  const project = panel.querySelector('#brigadeProject');
  const week = panel.querySelector('#brigadeWeek');
  const form = panel.querySelector('#brigadeTeamForm');
  const lead = form.elements.lead_id;
  const members = panel.querySelector('#brigadeMembers');
  const list = panel.querySelector('#brigadePayList');
  const message = panel.querySelector('#brigadePayMessage');
  let roster = [];
  let version = 0;

  function reset() {
    version += 1;
    panel.open = false;
    project.replaceChildren();
    lead.replaceChildren();
    members.replaceChildren();
    list.replaceChildren();
    roster = [];
    form.reset();
    form.classList.add('hidden');
    message.textContent = '';
    week.value = mondayBeforeToday();
  }

  function renderMembers() {
    members.replaceChildren();
    for (const person of roster.filter(person => person.user_id !== lead.value)) {
      const label = document.createElement('label');
      const control = document.createElement('input');
      control.type = 'checkbox';
      control.name = 'member_id';
      control.value = person.user_id;
      label.append(control, ' ' + person.full_name);
      members.append(label);
    }
  }

  function renderTeam(team, role, selected, start) {
    const card = document.createElement('article');
    card.className = 'item';
    const title = document.createElement('strong');
    title.textContent = team.name;
    const info = document.createElement('p');
    info.textContent = 'Пул бригади: ' + money.format(team.pool_amount) + ' · ' +
      (team.approved ? 'Погоджено' : Object.keys(team.allocations).length ? 'На погодженні' : 'Чернетка');
    card.append(title, info);
    const allocation = document.createElement('form');
    allocation.setAttribute('aria-label', 'Розподіл · ' + team.name);
    for (const member of team.members || []) {
      const label = document.createElement('label');
      const control = document.createElement('input');
      control.name = member.id;
      control.inputMode = 'decimal';
      control.value = (Number(team.allocations[member.id] || 0) / 100).toFixed(2);
      control.disabled = team.approved;
      label.append(member.name || 'Працівник', control);
      allocation.append(label);
    }
    const ready = !team.approved && Number(team.pool_amount) > 0 && Number(team.missing_rate_count) === 0;
    if (ready) {
      const proposal = document.createElement('button');
      proposal.type = 'submit';
      proposal.value = 'propose';
      proposal.textContent = 'Подати розподіл';
      allocation.append(proposal);
      if (role === 'owner') {
        const approve = document.createElement('button');
        approve.type = 'submit';
        approve.value = 'approve';
        approve.textContent = 'Погодити розподіл';
        allocation.append(approve);
      }
    } else if (Number(team.missing_rate_count) > 0) {
      const warning = document.createElement('p');
      warning.textContent = 'Не всі затверджені роботи мають погоджені розцінки.';
      allocation.append(warning);
    }
    allocation.addEventListener('submit', async event => {
      event.preventDefault();
      if (!selected() || week.value !== start) return;
      const submitter = event.submitter;
      const parts = Object.fromEntries((team.members || []).map(member => [member.id, 0]));
      try {
        for (const [id, amount] of new FormData(allocation)) parts[id] = allocationKopecks(amount);
        if (Object.values(parts).reduce((total, value) => total + value, 0) !== Math.round(Number(team.pool_amount) * 100)) {
          message.textContent = 'Сума часток має дорівнювати пулу бригади.';
          return;
        }
        submitter.disabled = true;
        const { error } = await sb.rpc('sbuild_save_brigade_pay_split', {
          p_team_id: team.id, p_week_start: start, p_allocations: parts,
          p_approve: submitter.value === 'approve',
        });
        if (!selected()) return;
        if (error) message.textContent = error.message;
        else await load();
      } catch (error) {
        if (selected()) message.textContent = error.message;
      } finally {
        if (submitter) submitter.disabled = false;
      }
    });
    card.append(allocation);
    return card;
  }

  async function load() {
    const request = ++version;
    const { user, profile, projects } = getState();
    form.classList.add('hidden');
    list.replaceChildren();
    message.textContent = '';
    if (!user || !profile?.active || !['owner', 'brigadier'].includes(profile.role) || !projects.length) {
      message.textContent = 'Розподіл доступний директору та бригадиру.';
      return;
    }
    const previous = project.value;
    project.replaceChildren(...projects.map(item => new Option(item.name, item.id)));
    if (projects.some(item => item.id === previous)) project.value = previous;
    const projectId = project.value;
    const start = week.value;
    if (new Date(start + 'T12:00:00Z').getUTCDay() !== 1) {
      message.textContent = 'Оберіть понеділок як початок тижня.';
      return;
    }
    const selected = () => request === version && user.id === getState().user?.id;
    message.textContent = 'Завантаження…';
    try {
      const [context, rosterResult] = await Promise.all([
        sb.rpc('sbuild_brigade_pay_context', { p_project_id: projectId, p_week_start: start }),
        profile.role === 'owner' ? sb.rpc('sbuild_work_assignment_roster', { p_project_id: projectId }) : { data: [] },
      ]);
      if (!selected()) return;
      if (context.error || rosterResult.error) {
        message.textContent = context.error?.message || rosterResult.error.message;
        return;
      }
      if (profile.role === 'owner') {
        roster = rosterResult.data || [];
        const roles = roster.length ? await sb.from('sbuild_profiles').select('user_id,role')
          .in('user_id', roster.map(person => person.user_id)) : { data: [] };
        if (!selected()) return;
        if (roles.error) {
          message.textContent = roles.error.message;
          return;
        }
        const leads = new Set((roles.data || []).filter(person => person.role === 'brigadier').map(person => person.user_id));
        lead.replaceChildren(new Option('Оберіть бригадира', ''),
          ...roster.filter(person => leads.has(person.user_id)).map(person => new Option(person.full_name, person.user_id)));
        renderMembers();
        form.classList.remove('hidden');
      }
      list.append(...(context.data || []).map(team => renderTeam(team, profile.role, selected, start)));
      message.textContent = context.data?.length ? '' : 'На об’єкті немає ваших бригад.';
    } catch {
      if (selected()) message.textContent = 'Не вдалося завантажити розподіл.';
    }
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const data = new FormData(form);
    const actor = getState().user?.id;
    const projectId = project.value;
    const memberIds = data.getAll('member_id');
    if (!memberIds.length) {
      message.textContent = 'Оберіть хоча б одного члена бригади.';
      return;
    }
    const button = event.submitter;
    button.disabled = true;
    try {
      const { error } = await sb.rpc('sbuild_create_brigade_team', {
        p_project_id: projectId, p_lead_id: lead.value, p_name: String(data.get('name')).trim(),
        p_member_ids: memberIds,
      });
      if (getState().user?.id !== actor || project.value !== projectId) return;
      if (error) message.textContent = error.message;
      else {
        form.reset();
        await load();
      }
    } catch {
      if (getState().user?.id === actor) message.textContent = 'Не вдалося зберегти бригаду.';
    } finally {
      button.disabled = false;
    }
  });
  lead.addEventListener('change', renderMembers);
  project.addEventListener('change', load);
  week.addEventListener('change', load);
  panel.addEventListener('toggle', () => { if (panel.open) load(); });
  panel.querySelector('#brigadePayReload').addEventListener('click', load);
  reset();
  return { reset };
}
