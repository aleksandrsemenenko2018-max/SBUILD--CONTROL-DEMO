import { getAppLanguage, localizedUi, translateAppText } from './app-language.js';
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

export function percentageBasisPoints(text) {
  const match = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(text.trim());
  const points = match ? Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0')) : -1;
  if (points < 0 || points > 10000) throw new Error('Вкажіть відсоток від 0 до 100 із точністю до сотих.');
  return points;
}

function productionText(rows) {
  return (rows || []).map(row => row.quantity + ' ' + row.unit).join(' · ');
}

export function mountBrigadePay({ sb, panel, getState }) {
  const ui=localizedUi(panel.ownerDocument || document,'brigadePayUi');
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
    ui.clear(message);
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
    ui.text(info,team.approved ? 'poolApproved' : Object.keys(team.allocations).length ? 'poolPending' : 'poolDraft',{quantity:money.format(team.pool_amount)});
    card.append(title, info);
    const allocation = document.createElement('form');
    const locale=getAppLanguage(panel.ownerDocument || document);
    if(locale)locale.setLabel(allocation,'brigadePayUi.allocationLabel',{name:team.name});
    else allocation.setAttribute('aria-label',translateAppText('uk','brigadePayUi.allocationLabel',{name:team.name}));
    const percentageMode = Object.hasOwn(team, 'percentage_basis_points') &&
      (!team.approved || team.percentage_basis_points);
    const totalProduction = productionText(team.production_totals);
    if (totalProduction) {
      const production = document.createElement('p');
      ui.text(production,'production',{quantity:totalProduction});
      card.append(production);
    }
    for (const member of team.members || []) {
      const label = document.createElement('label');
      const control = document.createElement('input');
      control.name = member.id;
      control.inputMode = 'decimal';
      const saved = percentageMode ? team.percentage_basis_points?.[member.id] : team.allocations[member.id];
      control.value = saved === undefined || saved === null ? (percentageMode ? '' : '0.00') : (Number(saved) / 100).toFixed(2);
      control.required = percentageMode;
      control.disabled = team.approved;
      const name = member.name || 'Працівник';
      label.append(percentageMode ? name + ' · %' : name, control);
      if (percentageMode && Object.hasOwn(team.allocations, member.id)) {
        const calculated = document.createElement('p');
        calculated.textContent = [
          productionText(team.production_allocations?.[member.id]),
          money.format(Number(team.allocations[member.id]) / 100)
        ].filter(Boolean).join(' · ');
        label.append(calculated);
      }
      allocation.append(label);
    }
    const ready = !team.approved && Number(team.pool_amount) > 0 && Number(team.missing_rate_count) === 0;
    if (ready) {
      const proposal = document.createElement('button');
      proposal.type = 'submit';
      proposal.value = 'propose';
      ui.text(proposal,'propose');
      allocation.append(proposal);
      if (role === 'owner') {
        const approve = document.createElement('button');
        approve.type = 'submit';
        approve.value = 'approve';
        ui.text(approve,'approve');
        allocation.append(approve);
      }
    } else if (Number(team.missing_rate_count) > 0) {
      const warning = document.createElement('p');
      ui.text(warning,'missingRates');
      allocation.append(warning);
    }
    allocation.addEventListener('submit', async event => {
      event.preventDefault();
      if (!selected() || week.value !== start) return;
      const submitter = event.submitter;
      const parts = Object.fromEntries((team.members || []).map(member => [member.id, 0]));
      try {
        for (const [id, amount] of new FormData(allocation)) parts[id] = percentageMode ? percentageBasisPoints(amount) : allocationKopecks(amount);
        if (Object.values(parts).reduce((total, value) => total + value, 0) !== (percentageMode ? 10000 : Math.round(Number(team.pool_amount) * 100))) {
          ui.text(message,percentageMode ? 'percentMismatch' : 'poolMismatch');
          return;
        }
        submitter.disabled = true;
        const { error } = await sb.rpc(percentageMode ? 'sbuild_save_brigade_percentage' : 'sbuild_save_brigade_pay_split', {
          p_team_id: team.id, p_week_start: start, [percentageMode ? 'p_basis_points' : 'p_allocations']: parts,
          p_approve: submitter.value === 'approve',
        });
        if (!selected()) return;
        if (error) ui.plain(message,error.message);
        else await load();
      } catch (error) {
        if (selected()) ui.plain(message,error.message);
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
    ui.clear(message);
    if (!user || !profile?.active || !['owner', 'brigadier', 'worker'].includes(profile.role) || !projects.length) {
      ui.text(message,'restricted');
      return;
    }
    const previous = project.value;
    project.replaceChildren(...projects.map(item => new Option(item.name, item.id)));
    if (projects.some(item => item.id === previous)) project.value = previous;
    const projectId = project.value;
    const start = week.value;
    if (new Date(start + 'T12:00:00Z').getUTCDay() !== 1) {
      ui.text(message,'monday');
      return;
    }
    const selected = () => {
      const state = getState();
      return request === version && user.id === state.user?.id && state.profile?.active &&
        state.profile.role === profile.role && state.projects.some(item => item.id === projectId) && project.value === projectId && week.value === start;
    };
    ui.text(message,'loading');
    try {
      if (profile.role === 'worker') {
        const { data, error } = await sb.rpc('sbuild_my_brigade_percentage',
          { p_project_id: projectId, p_week_start: start }, { get: true });
        if (!selected()) return;
        if (error) throw error;
        for (const share of data || []) {
          const item = document.createElement('p');
          item.textContent = [share.name, Number(share.basis_points) / 100 + '%',
            productionText(share.volumes)].filter(Boolean).join(' · ');
          list.append(item);
        }
        if(data?.length)ui.clear(message);else ui.text(message,'noShare');
        return;
      }
      const [context, rosterResult] = await Promise.all([
        sb.rpc('sbuild_brigade_pay_context', { p_project_id: projectId, p_week_start: start }),
        profile.role === 'owner' ? sb.rpc('sbuild_work_assignment_roster', { p_project_id: projectId }) : { data: [] },
      ]);
      if (!selected()) return;
      if (context.error || rosterResult.error) {
        ui.plain(message,context.error?.message || rosterResult.error.message);
        return;
      }
      if (profile.role === 'owner') {
        roster = rosterResult.data || [];
        const roles = roster.length ? await sb.from('sbuild_profiles').select('user_id,role')
          .in('user_id', roster.map(person => person.user_id)) : { data: [] };
        if (!selected()) return;
        if (roles.error) {
          ui.plain(message,roles.error.message);
          return;
        }
        const leads = new Set((roles.data || []).filter(person => person.role === 'brigadier').map(person => person.user_id));
        const prompt=document.createElement('option');prompt.value='';ui.text(prompt,'chooseLead');
        lead.replaceChildren(prompt,
          ...roster.filter(person => leads.has(person.user_id)).map(person => new Option(person.full_name, person.user_id)));
        renderMembers();
        form.classList.remove('hidden');
      }
      list.append(...(context.data || []).map(team => renderTeam(team, profile.role, selected, start)));
      if(context.data?.length)ui.clear(message);else ui.text(message,'noTeams');
    } catch {
      if (selected()) ui.text(message,'loadFailed');
    }
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const data = new FormData(form);
    const actor = getState().user?.id;
    const projectId = project.value;
    const memberIds = data.getAll('member_id');
    if (!memberIds.length) {
      ui.text(message,'membersRequired');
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
      if (error) ui.plain(message,error.message);
      else {
        form.reset();
        await load();
      }
    } catch {
      if (getState().user?.id === actor) ui.text(message,'saveFailed');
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
