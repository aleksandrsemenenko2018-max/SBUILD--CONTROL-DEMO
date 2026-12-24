const botStartUrl = 'https://t.me/SBuildControlBot';

export function mountMemberTelegramLink(db, panel, getActor) {
  const begin = panel.querySelector('[data-member-telegram-begin]');
  const disconnect = panel.querySelector('[data-member-telegram-disconnect]');
  const refresh = panel.querySelector('[data-member-telegram-refresh]');
  const instructions = panel.querySelector('[data-member-telegram-instructions]');
  const link = instructions.querySelector('a');
  const command = instructions.querySelector('code');
  const status = panel.querySelector('[role=status]');
  let actor;
  let request = 0;

  function clearChallenge() {
    instructions.hidden = true;
    link.removeAttribute('href');
    command.textContent = '';
  }

  function sync() {
    const next = getActor();
    if (actor === next) return;
    actor = next;
    request++;
    panel.hidden = !actor;
    panel.open = false;
    begin.hidden = disconnect.hidden = true;
    refresh.disabled = false;
    clearChallenge();
    status.textContent = '';
  }

  const live = ticket => request === ticket && panel.open && actor && actor === getActor();

  async function load(message = '') {
    sync();
    if (!actor || !panel.open) return;
    const ticket = ++request;
    refresh.disabled = true;
    begin.hidden = disconnect.hidden = true;
    try {
      const { data, error } = await db.rpc('sbuild_member_telegram_link_ready', {}, { get: true });
      if (!live(ticket)) return;
      if (error || typeof data !== 'boolean') throw error || new Error();
      begin.hidden = data;
      disconnect.hidden = !data;
      begin.disabled = disconnect.disabled = false;
      if (data) clearChallenge();
      status.textContent = message || (data ? 'Telegram підключено.' : 'Telegram не підключено.');
    } catch {
      if (live(ticket)) status.textContent = 'Не вдалося перевірити прив’язку.';
    } finally {
      if (live(ticket)) refresh.disabled = false;
    }
  }

  async function change(linking) {
    if (!actor || actor !== getActor() || !panel.open) return;
    const ticket = ++request;
    begin.disabled = disconnect.disabled = refresh.disabled = true;
    clearChallenge();
    try {
      const procedure = linking ? 'sbuild_begin_member_telegram_link' : 'sbuild_disconnect_member_telegram';
      const { data, error } = await db.rpc(procedure, {});
      if (!live(ticket)) return;
      if (error) throw error;
      if (!linking) {
        if (data !== true) throw new Error();
        await load('Прив’язку Telegram відкликано.');
        return;
      }
      const code = data?.[0]?.code;
      if (typeof code !== 'string' || !/^[0-9a-f]{32}$/.test(code)) throw new Error();
      const parameter = 'sbuild_member_' + code;
      const url = new URL(botStartUrl);
      url.searchParams.set('start', parameter);
      link.hidden = url.hostname !== 't.me';
      if (!link.hidden) link.href = url.href;
      command.textContent = '/start ' + parameter;
      instructions.hidden = false;
      status.textContent = 'Код дійсний 10 хвилин. Після прив’язки перевірте статус.';
    } catch {
      if (live(ticket)) status.textContent = 'Не вдалося підтвердити зміну прив’язки.';
    } finally {
      if (live(ticket)) begin.disabled = disconnect.disabled = refresh.disabled = false;
    }
  }

  panel.ontoggle = () => {
    if (panel.open) void load();
    else {
      request++;
      clearChallenge();
      status.textContent = '';
    }
  };
  begin.onclick = () => void change(true);
  disconnect.onclick = () => void change(false);
  refresh.onclick = () => void load();
  return { sync };
}
