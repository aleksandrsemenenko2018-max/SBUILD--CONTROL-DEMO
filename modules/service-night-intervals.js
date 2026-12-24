import { getAppLanguage, localizedUi } from './app-language.js';

const managerRoles = new Set(['owner', 'foreman']);

function localDay(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return NaN;
  const instant = new Date(value + 'T00:00:00Z');
  return Number.isFinite(+instant) && instant.toISOString().slice(0, 10) === value ? +instant : NaN;
}

function isoInstant(day, time, offset) {
  const value = day + 'T' + time + offset;
  const validTime = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(time);
  const validOffset = /^(Z|[+-]([01]\d|2[0-3]):[0-5]\d)$/.test(offset);
  if (!validTime || !validOffset || !Number.isFinite(Date.parse(value))) {
    throw Error('offsetInvalid');
  }
  return value;
}

function inputParams(form, visitId) {
  const data = form.elements;
  if (localDay(data.endDate.value) - localDay(data.startDate.value) !== 86400000) {
    throw Error('dayInvalid');
  }
  const timeZone = data.zone.value.trim();
  if (!/^(UTC|[A-Za-z][A-Za-z0-9_+.-]*(\/[A-Za-z0-9_+.-]+)+)$/.test(timeZone)) {
    throw Error('zoneInvalid');
  }
  try {
    new Intl.DateTimeFormat('uk', { timeZone });
  } catch {
    throw Error('zoneUnknown');
  }
  const startedAt = isoInstant(data.startDate.value, data.startTime.value, data.startOffset.value.trim());
  const endedAt = isoInstant(data.endDate.value, data.endTime.value, data.endOffset.value.trim());
  if (Date.parse(endedAt) <= Date.parse(startedAt)) throw Error('orderInvalid');
  return { p_visit_id: visitId, p_started_at: startedAt, p_ended_at: endedAt, p_time_zone: timeZone };
}

function saveMessage(error) {
  if (error?.code === '23P01') return 'overlap';
  if (error?.code === '23514') return 'checkDates';
  if (error?.code === '42501') return 'denied';
  return 'unconfirmed';
}

export function mountServiceNightIntervals({ sb, panel }) {
  panel.innerHTML = `
    <summary data-i18n="serviceNight.title">Нічні роботи сервісних виїздів</summary>
    <label><span data-i18n="serviceNight.visit">Виїзд для нічних робіт</span> <select name="nightVisit"></select></label>
    <form hidden>
      <fieldset>
        <legend data-i18n="serviceNight.legend">Запис нічного інтервалу</legend>
        <label><span data-i18n="serviceNight.zone">Часовий пояс</span> <input name="zone" value="Europe/Kyiv" maxlength="64" required></label>
        <label><span data-i18n="serviceNight.startDate">Дата початку</span> <input type="date" name="startDate" required></label>
        <label><span data-i18n="serviceNight.startTime">Час початку</span> <input type="time" name="startTime" required></label>
        <label><span data-i18n="serviceNight.startOffset">Зміщення на початку</span> <input name="startOffset" placeholder="+02:00" maxlength="6" required></label>
        <label><span data-i18n="serviceNight.endDate">Дата завершення</span> <input type="date" name="endDate" required></label>
        <label><span data-i18n="serviceNight.endTime">Час завершення</span> <input type="time" name="endTime" required></label>
        <label><span data-i18n="serviceNight.endOffset">Зміщення наприкінці</span> <input name="endOffset" placeholder="+03:00" maxlength="6" required></label>
        <button type="submit" data-i18n="serviceNight.save">Записати нічний інтервал</button>
      </fieldset>
    </form>
    <ul data-night-intervals></ul>
    <p role="status"></p>`;
  const ui = localizedUi(panel.ownerDocument,'serviceNight');
  getAppLanguage(panel.ownerDocument)?.render();
  const form = panel.querySelector('form');
  const visitInput = panel.querySelector('[name="nightVisit"]');
  const status = panel.querySelector('[role="status"]');
  const list = panel.querySelector('[data-night-intervals]');
  const pending = new Map();
  const visits = new Map();
  let scope = null;
  let pendingActor = null;
  let pendingManager = false;
  let selectedVisit = "";
  let visitsRequest = 0;
  let intervalsRequest = 0;
  let draftRevision = 0;
  form.addEventListener('input', () => { draftRevision++; });

  function clearIntervals() {
    intervalsRequest++;
    form.hidden = true;
    list.replaceChildren();
    ui.clear(status);
  }

  async function loadIntervals() {
    clearIntervals();
    const currentVisit = visits.get(visitInput.value);
    if (!scope || !currentVisit) return;
    const request = intervalsRequest;
    ui.text(status,'loadingIntervals');
    try {
      const { data, error } = await sb.from('sbuild_service_night_intervals')
        .select('id,local_input_start,local_input_end,time_zone').eq('visit_id', currentVisit.id)
        .order('started_at', { ascending: true });
      if (request !== intervalsRequest) return;
      if (error) throw error;
      for (const row of data ?? []) {
        const item = document.createElement('li');
        item.textContent = row.local_input_start.replace('T', ' ') + ' — ' +
          row.local_input_end.replace('T', ' ') + ' · ' + row.time_zone;
        list.append(item);
      }
      form.hidden = !scope.manager || currentVisit.status === 'cancelled';
      if (data?.length) ui.clear(status); else ui.text(status,'empty');
    } catch {
      if (request === intervalsRequest) ui.text(status,'intervalsUnavailable');
    }
  }

  async function refresh() {
    clearIntervals();
    const request = ++visitsRequest;
    const selected = selectedVisit;
    visitInput.replaceChildren();
    visits.clear();
    if (!scope || !panel.open) return;
    ui.text(status,'loadingVisits');
    try {
      const { data, error } = await sb.from('sbuild_service_visits').select('id,title,scheduled_on,status')
        .eq('project_id', scope.projectId).order('scheduled_on', { ascending: false });
      if (request !== visitsRequest) return;
      if (error) throw error;
      for (const visit of data ?? []) visits.set(visit.id, visit);
      const choose=new Option('','');
      ui.text(choose,'choose');
      visitInput.replaceChildren(choose, ...Array.from(visits.values(), visit =>
        new Option(visit.scheduled_on + ' · ' + visit.title, visit.id)));
      if (visits.has(selected)) visitInput.value = selected;
      else if (selected) {
        selectedVisit = '';
        draftRevision++;
        form.reset();
      }
      await loadIntervals();
    } catch {
      if (request === visitsRequest) ui.text(status,'visitsUnavailable');
    }
  }

  form.onsubmit = async event => {
    event.preventDefault();
    const active = scope;
    const visitId = visitInput.value;
    const button = form.querySelector('button');
    if (!active?.manager || form.hidden || button.disabled || visits.get(visitId)?.status === 'cancelled') return;
    let params;
    try {
      params = inputParams(form, visitId);
    } catch (error) {
      ui.text(status,error.message);
      return;
    }
    const key = JSON.stringify([active.actor, active.projectId, params]);
    if (!pending.has(key)) pending.set(key, crypto.randomUUID());
    button.disabled = true;
    const submittingDraft = draftRevision;
    const activeSelection = () => scope === active && panel.open && visitInput.value === visitId
      && draftRevision === submittingDraft;
    try {
      const { error } = await sb.rpc('sbuild_record_service_night_interval', {
        ...params, p_interval_id: pending.get(key)
      });
      if (!error) pending.delete(key);
      if (!activeSelection()) return;
      if (error) throw error;
      form.reset();
      await loadIntervals();
      if (activeSelection() && !status.textContent) ui.text(status,'saved');
    } catch (error) {
      if (activeSelection()) ui.text(status,saveMessage(error));
    } finally {
      button.disabled = false;
    }
  };

  panel.hidden = true;
  visitInput.onchange = () => { draftRevision++; selectedVisit = visitInput.value; form.reset(); void loadIntervals(); };
  panel.addEventListener('toggle', () => void refresh());
  return {
    suspend() {
      scope = null;
      selectedVisit = "";
      form.reset();
      panel.hidden = true;
      panel.open = false;
      void refresh();
    },
    async setScope(next) {
      const access = Boolean(next?.profile?.active && next.actor && next.projectId && next.enabled);
      const manager = access && managerRoles.has(next.profile.role);
      if (access && scope?.actor === next.actor && scope.projectId === next.projectId && scope.manager === manager) return;
      if (!access || pendingActor !== next.actor || pendingManager !== manager) pending.clear();
      pendingActor = access ? next.actor : null;
      pendingManager = manager;
      scope = access ? { actor: next.actor, projectId: next.projectId, manager } : null;
      panel.hidden = !scope;
      if (!scope) panel.open = false;
      selectedVisit = "";
      form.reset();
      await refresh();
    },
    refresh
  };
}
