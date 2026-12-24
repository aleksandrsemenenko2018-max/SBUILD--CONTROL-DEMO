import { localizedUi } from './app-language.js';
export function mountStaffNicknames(db, own, add, scope) {
  const ui = localizedUi(own.ownerDocument, 'staffNick');
  const claim = own.querySelector('form');
  const find = add.querySelector('form');
  const confirm = add.querySelector('[data-confirm-member]');
  const ownNote = own.querySelector('[role=status]');
  const addNote = add.querySelector('[role=status]');
  const exact = value => value.trim().replace(/^@/, '').toLowerCase();
  let actor = null, candidate = null, search = 0;
  const clear = () => { ++search; candidate = null; confirm.hidden = true; confirm.classList.add('hidden'); ui.clear(addNote); };
  function sync() {
    const state = scope();
    if (actor !== state?.actor) { clear(); claim.reset(); find.reset(); ui.clear(ownNote); }
    actor = state?.actor;
    own.hidden = state?.role !== 'worker';
    add.hidden = state?.role !== 'owner';
    const available = state?.role === 'owner' ? state.projects : [];
    const old = find.elements.project.value;
    find.elements.project.replaceChildren(ui.option('project'), ...available.map(p => new Option(p.name, p.id)));
    if (available.some(p => p.id === old)) find.elements.project.value = old;
    if (candidate && find.elements.project.value !== candidate.project) clear();
  }
  claim.onsubmit = async event => {
    event.preventDefault();
    const from = scope();
    if (from?.role !== 'worker') return;
    const nick = exact(claim.elements.nickname.value);
    if (!/^[a-z0-9_]{3,24}$/.test(nick)) { ui.text(ownNote, 'invalid'); return; }
    try {
      const { data, error } = await db.rpc('sbuild_set_my_staff_nickname', { p_nickname: nick });
      if (scope()?.actor !== from.actor || scope()?.role !== 'worker') return;
      if (error || data !== nick) throw new Error();
      ui.text(ownNote, 'own', { name: data });
    } catch { if (scope()?.actor === from.actor && scope()?.role === 'worker') ui.text(ownNote, 'claimError'); }
  };
  find.addEventListener('input', clear);
  find.addEventListener('change', clear);
  find.onsubmit = async event => {
    event.preventDefault();
    const from = scope();
    if (from?.role !== 'owner') return;
    clear();
    const current = search, project = find.elements.project.value, nick = exact(find.elements.nickname.value);
    if (!from.projects.some(p => p.id === project) || !/^[a-z0-9_]{3,24}$/.test(nick)) return;
    const same = () => search === current && scope()?.actor === from.actor && scope()?.role === 'owner';
    try {
      const { data, error } = await db.rpc('sbuild_match_project_staff_nickname', { p_project_id: project,p_nickname: nick });
      if (!same()) return;
      if (error) throw new Error();
      const [row] = Array.isArray(data) ? data : [];
      if (!row?.member_id || row.nickname !== nick || data.length !== 1) { ui.text(addNote, 'missing'); return; }
      candidate = { id: row.member_id, project, nick };
      if (row.full_name) ui.plain(addNote, row.full_name + ' · @' + nick);
      else ui.text(addNote, 'worker', { name: nick });
      confirm.hidden = false;
      confirm.classList.remove('hidden');
    } catch { if (same()) ui.text(addNote, 'checkError'); }
  };
  confirm.onclick = async () => {
    const from = scope(), row = candidate, current = search;
    if (from?.role !== 'owner' || !row || !from.projects.some(p => p.id === row.project) || confirm.disabled
      || row.project !== find.elements.project.value || row.nick !== exact(find.elements.nickname.value)) return;
    const same = () => search === current && scope()?.actor === from.actor && scope()?.role === 'owner';
    confirm.disabled = true;
    try {
      const { data, error } = await db.rpc('sbuild_add_project_staff_by_nickname',
        { p_project_id: row.project, p_nickname: row.nick, p_confirm_member: row.id });
      if (!same()) return;
      if (error || data !== row.id) throw new Error();
      clear();
      ui.text(addNote, 'added');
    } catch {
      if (same()) { clear(); ui.text(addNote, 'error'); }
    } finally { confirm.disabled = false; }
  };
  return { sync };
}
