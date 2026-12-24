import { localizedUi } from './app-language.js';
const groups = [
  'open_tasks',
  'tasks_due_today',
  'overdue_tasks',
  'reports_waiting_foreman',
  'reports_waiting_owner',
  'issue_drafts',
  'issues_waiting_reply',
];

export function mountOwnerDailySummary(supabase) {
  const ui = localizedUi(document, 'dailyDigest');
  const panel = document.getElementById('ownerDailySummary');
  const refresh = document.getElementById('ownerDailySummaryRefresh');
  const status = document.getElementById('ownerDailySummaryStatus');
  const list = document.getElementById('ownerDailySummaryProjects');
  const preferences = mountDigestPreferences(supabase);
  let allowed = false;
  let revision = 0;

  function setAccess(value) {
    allowed = value;
    panel.hidden = !value;
    if (!allowed) {
      revision++;
      panel.open = false;
      preferences.reset();
      list.replaceChildren();
      ui.clear(status);
      refresh.disabled = false;
    }
  }

  async function reload() {
    if (!allowed || refresh.disabled) return;
    const activeRevision = revision;
    refresh.disabled = true;
    list.replaceChildren();
    ui.text(status, 'loading');
    try {
      const { data, error } = await supabase.rpc('sbuild_owner_daily_summary', {}, { get: true });
      if (activeRevision !== revision || !allowed) return;
      if (error) throw error;
      if (!data?.length) {
        ui.text(status, 'none');
        return;
      }
      const [year, month, day] = data[0].summary_day.split('-');
      ui.text(status, 'day', { date: `${day}.${month}.${year}` });
      for (const row of data) {
        const item = document.createElement('li');
        const title = document.createElement('strong');
        title.textContent = row.project_name;
        const counts = document.createElement('ul');
        for (const field of groups) {
          const count = document.createElement('li');
          ui.text(count, field, { count: row[field] });
          counts.append(count);
        }
        item.append(title, counts);
        list.append(item);
      }
    } catch (error) {
      if (activeRevision !== revision || !allowed) return;
      ui.text(status, error.code === 'PGRST202' ? 'upgrade' : 'failed');
    } finally {
      if (activeRevision === revision) refresh.disabled = false;
    }
  }

  panel.addEventListener('toggle', () => {
    if (panel.open) reload();
  });
  refresh.addEventListener('click', reload);
  return { setAccess };
}


function mountDigestPreferences(supabase) {
  const ui = localizedUi(document, 'dailyDigest');
  const settings = document.getElementById('ownerDigestPreferences');
  const form = document.getElementById('ownerDigestForm');
  const enabled = document.getElementById('ownerDigestEnabled');
  const hour = document.getElementById('ownerDigestHour');
  const interval = document.getElementById('ownerDigestInterval');
  const intervalField = document.getElementById('ownerDigestIntervalField');
  const save = document.getElementById('ownerDigestSave');
  const status = document.getElementById('ownerDigestStatus');
  const links = document.getElementById('ownerDigestLinkControls');
  const beginLink = document.getElementById('ownerDigestBeginLink');
  const disconnect = document.getElementById('ownerDigestDisconnect');
  const checkLink = document.getElementById('ownerDigestLinkRefresh');
  const instructions = document.getElementById('ownerDigestLinkInstructions');
  const code = document.getElementById('ownerDigestLinkCode');
  const botLink = document.getElementById('ownerDigestBotLink');
  let revision = 0;
  let chatReady = false;
  let supportsInterval = false;
  let busy = false;

  function syncControls() {
    enabled.disabled = busy;
    beginLink.hidden = chatReady;
    disconnect.hidden = !chatReady;
    beginLink.disabled = disconnect.disabled = checkLink.disabled = busy;
    hour.disabled = busy || !enabled.checked;
    intervalField.hidden = !supportsInterval;
    interval.disabled = busy || !enabled.checked || !supportsInterval;
    save.disabled = busy || (!chatReady && enabled.checked);
  }

  function clearCode() {
    instructions.hidden = true;
    ui.clear(code);
    botLink.removeAttribute('href');
  }

  function reset() {
    revision++;
    clearCode();
    links.hidden = true;
    settings.open = false;
    form.hidden = true;
    form.reset();
    chatReady = false;
    supportsInterval = false;
    busy = false;
    ui.clear(status);
    syncControls();
  }

  async function update(saved = false) {
    const request = ++revision;
    busy = true;
    syncControls();
    ui.text(status, saved ? 'saving' : 'preferences');
    try {
      let modern = !saved || supportsInterval;
      const call = () => {
        if (!saved) return supabase.rpc(modern
          ? 'sbuild_get_owner_digest_preferences_v2' : 'sbuild_get_owner_digest_preference');
        const local = enabled.checked ? hour.valueAsNumber : null;
        return modern ? supabase.rpc('sbuild_set_owner_digest_preferences_v2', {
          p_local_hour: local, p_interval_days: Number(interval.value),
        }) : supabase.rpc('sbuild_set_owner_digest_preference', { p_local_hour: local });
      };
      let { data, error } = await call();
      if (request !== revision) return;
      if (!saved && error?.code === 'PGRST202') {
        modern = false;
        ({ data, error } = await call());
        if (request !== revision) return;
      }
      if (error) throw error;
      const [preference] = data ?? [];
      if (!preference) throw new Error('Missing preference');
      const days = Number(preference.interval_days);
      if (modern && ![1, 2, 3].includes(days)) throw new Error('Invalid digest interval');
      supportsInterval = modern;
      interval.value = modern ? String(days) : '1';
      chatReady = preference.chat_ready === true;
      if (chatReady) clearCode();
      links.hidden = false;
      enabled.checked = preference.local_hour != null;
      hour.value = preference.local_hour ?? 9;
      form.hidden = false;
      if (!chatReady) ui.text(status, 'connect');
      else if (saved) ui.text(status, 'saved');
      else ui.clear(status);
    } catch (error) {
      if (request !== revision) return;
      ui.text(status, error.code === 'PGRST202' ? 'settingsUpgrade' : 'settingsError');
    } finally {
      if (request === revision) {
        busy = false;
        syncControls();
      }
    }
  }

  async function changeLink(attach) {
    if (busy || links.hidden) return;
    const request = ++revision;
    busy = true;
    clearCode();
    syncControls();
    ui.text(status, 'linking');
    try {
      const { data, error } = await supabase.rpc(attach
        ? 'sbuild_begin_owner_telegram_link' : 'sbuild_disconnect_owner_telegram', {});
      if (request !== revision) return;
      if (error) throw error;
      if (attach) {
        const token = data?.[0]?.code;
        if (typeof token !== 'string' || !/^[0-9a-f]{32}$/.test(token)) throw new Error('Invalid link code');
        const parameter = `sbuild_owner_${token}`;
        code.textContent = `/start ${parameter}`;
        botLink.href = `https://t.me/SBuildControlBot?start=${parameter}`;
        instructions.hidden = false;
        ui.text(status, 'created');
      } else {
        if (data !== true) throw new Error('Disconnect not confirmed');
        chatReady = false;
        form.reset();
        ui.text(status, 'disconnected');
      }
    } catch {
      if (request === revision) ui.text(status, 'linkError');
    } finally {
      if (request === revision) {
        busy = false;
        syncControls();
      }
    }
  }

  settings.addEventListener('toggle', () => {
    if (settings.open && !busy) update();
  });
  checkLink.addEventListener('click', () => {
    if (!busy) update();
  });
  beginLink.addEventListener('click', () => changeLink(true));
  disconnect.addEventListener('click', () => changeLink(false));
  enabled.addEventListener('change', syncControls);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (save.disabled || form.hidden) return;
    update(true);
  });
  return { reset };
}
