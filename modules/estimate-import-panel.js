import { mountVersionTrace } from './estimate-version-trace.js';
import {
  getEstimateImport, listEstimateImports, listEstimateImportVersions,
  normalizeEstimateImportRows, saveEstimateImport,
} from './estimate-import-api.js';
import { getAppLanguage, localizedUi, translateAppText } from './app-language.js';

export function mountEstimateImportPanel({ db, panel, getState, editor }) {
  const control = key => panel.querySelector('[data-estimate-' + key + ']');
  const project = control('project');
  const imports = control('import');
  const version = control('version');
  const title = control('title');
  const create = control('new');
  const open = control('open');
  const save = control('save');
  const approve = control('approve');
  const checkApproval = control('check-approval');
  const approvalStatus = control('approval-status');
  const linkWork = control('review-work-link');
  const linkWorkRows = control('work-link-rows');
  const linkWorkStatus = control('work-link-status');
  let linkWorkVersion;

  const status = panel.querySelector('[role=status]');
  const ui = () => localizedUi(panel.ownerDocument, 'estimateVersion');
  const translate = (key, parameters) => translateAppText(getAppLanguage(panel.ownerDocument)?.language ?? 'uk', 'estimateVersion.'+key, parameters);
  const versionError = key => Object.assign(new Error(), { estimateVersionKey:key });
  let actor = null;
  let generation = 0;
  let busy = false;
  let openKeepsFocus = false;
  let active = null;
  let pending = null;
  let conflict = false;
  let cleanDraft = null;
  const hasDraftInput = () => Boolean(title.value.trim() || editor.rows().length);
  const draftFingerprint = (rows = editor.rows()) => JSON.stringify([title.value.trim(), rows]);

  function controls() {
    const available = Boolean(actor && project.value);
    const exactVersion = active && imports.value === active.id &&
      (!version.value || Number(version.value) === active.version);
    for (const item of [imports, version, title, create, save]) item.disabled = busy || !available;
    open.disabled = !available || !imports.value || (busy && !openKeepsFocus);
    if (busy && openKeepsFocus) open.setAttribute('aria-disabled','true');
    else open.removeAttribute('aria-disabled');
    save.disabled ||= conflict || Boolean(imports.value && imports.value !== active?.id);
    version.disabled ||= !imports.value;
    if (linkWork) {
      linkWork.disabled = busy || !available || !exactVersion || active?.approved !== true;
      if (linkWorkVersion && (!available || !exactVersion || active !== linkWorkVersion)) {
        linkWorkRows.replaceChildren();
        ui().clear(linkWorkStatus);
        linkWorkVersion = null;
      }
    }
    if (approve && checkApproval) {
      checkApproval.disabled = busy || !available || !exactVersion;
      approve.disabled = checkApproval.disabled || !active?.signature || active.approved === true;
      ui().text(approve, exactVersion ? 'approvalActionVersion' : 'approvalAction', {count:active?.version});
    }
  }

  const placeholder = (select, text) => select.replaceChildren(new Option(text, ''));

  function reset(clearRows) {
    generation++;
    busy = false;
    openKeepsFocus = false;
    active = pending = null;
    cleanDraft = null;
    conflict = false;
    title.value = '';
    placeholder(imports, 'Оберіть чернетку');
    placeholder(version, 'Остання версія');
    ui().clear(status);
    if (approvalStatus) ui().clear(approvalStatus);
    if (clearRows) editor.clear();
    controls();
  }

  function scope() {
    const { user, profile, projects } = getState();
    return profile?.active && profile.role === 'owner' && user?.id === actor &&
      projects.some(item => item.id === project.value) ? project.value : null;
  }

  async function run(operation, keepOpenFocus = false) {
    const pid = scope();
    if (!pid || busy) return;
    const request = ++generation;
    const current = () => request === generation && scope() === pid;
    busy = true;
    openKeepsFocus = keepOpenFocus;
    controls();
    try { await operation(pid, current); }
    catch (error) {
      if (!current()) return;
      if (error.code === '40001') {
        conflict = true;
        pending = null;
        ui().text(status,'conflict');
      } else {
        ui().text(status,error?.estimateVersionKey ?? 'failed');
      }
    } finally {
      if (current()) { busy = false; openKeepsFocus = false; controls(); }
    }
  }

  async function refreshList(pid, current, selected = '') {
    const saved = await listEstimateImports(db, pid);
    if (!current()) return;
    if (!Array.isArray(saved) || saved.some(item => item.project_id !== pid)) throw versionError('invalidList');
    imports.replaceChildren(new Option('Оберіть чернетку', ''), ...saved.map(item =>
      new Option(item.title + ' · v' + item.version, item.import_id)));
    if (saved.some(item => item.import_id === selected)) imports.value = selected;
  }

  async function refreshVersions(pid, current, id) {
    const history = id ? await listEstimateImportVersions(db, { projectId: pid, importId: id }) : [];
    if (!current()) return;
    if (!Array.isArray(history) || history.some(item => item.project_id !== pid || item.import_id !== id)) {
      throw versionError('invalidVersions');
    }
    version.replaceChildren(new Option('Остання версія', ''), ...history.map(item =>
      new Option('Версія ' + item.version, String(item.version))));
  }

  function sync() {
    const { user, profile, projects } = getState();
    const next = profile?.active && profile.role === 'owner' ? user?.id ?? null : null;
    const previous = project.value;
    const sameActor = next === actor;
    actor = next;
    panel.hidden = !actor;
    project.replaceChildren(new Option('Оберіть об’єкт', ''), ...(actor ? projects : []).map(item =>
      new Option(item.name, item.id)));
    if (sameActor && actor && projects.some(item => item.id === previous)) project.value = previous;
    if (!sameActor || previous !== project.value) {
      project.dataset.previous = project.value;
      reset(Boolean(previous));
    } else controls();
  }

  project.addEventListener('change', () => {
    const previous = project.dataset.previous;
    if (previous === project.value) return;
    const state = getState();
    const canKeepPrevious = previous && state.user?.id === actor && state.profile?.active &&
      state.profile.role === 'owner' && state.projects.some(item => item.id === previous);
    if (canKeepPrevious) {
      const rows = editor.rows();
      if ((rows.length || title.value.trim()) && draftFingerprint(rows) !== cleanDraft &&
          !window.confirm(translate('changeProject'))) {
        project.value = previous;
        return;
      }
    }
    reset(Boolean(previous));
    project.dataset.previous = project.value;
    void run((pid, current) => refreshList(pid, current));
  });

  version.addEventListener('change', () => {
    if (approvalStatus) ui().clear(approvalStatus);
    controls();
  });
  imports.addEventListener('change', () => {
    if (approvalStatus) ui().clear(approvalStatus);
    placeholder(version, 'Остання версія');
    const id = imports.value;
    void run((pid, current) => refreshVersions(pid, current, id));
  });

  create.addEventListener('click', () => {
    if (!scope() || busy) return;
    if (hasDraftInput() && !window.confirm(translate('clear'))) return;
    editor.clear();
    active = pending = null;
    cleanDraft = null;
    conflict = false;
    title.value = '';
    imports.value = '';
    placeholder(version, 'Остання версія');
    ui().text(status,'newDraft');
    if (approvalStatus) ui().clear(approvalStatus);
    controls();
  });

  open.addEventListener('click', () => {
    const id = imports.value;
    if (!id || busy) return;
    const requested = version.value ? Number(version.value) : undefined;
    const before = draftFingerprint();
    void run(async (pid, current) => {
      const document = await getEstimateImport(db, { projectId: pid, importId: id, version: requested });
      if (!current()) return;
      if (!document) throw versionError('notFound');
      if (document.project_id !== pid || document.import_id !== id || !Number.isSafeInteger(document.version) ||
          document.version < 1 || (requested !== undefined && document.version !== requested) ||
          !Array.isArray(document.rows)) throw versionError('invalidSnapshot');
      if (draftFingerprint() !== before) throw versionError('changedBeforeOpen');
      if (hasDraftInput() && !window.confirm(translate('replace'))) return;
      editor.replace(document.rows);
      title.value = document.title;
      cleanDraft = draftFingerprint();
      active = { id: document.import_id, version: document.version };
      if (approve) {
        try { active.signature = JSON.stringify([title.value.trim(), normalizeEstimateImportRows(editor.rows())]); }
        catch { active.signature = null; }
      }
      if (approvalStatus) ui().clear(approvalStatus);
      pending = null;
      conflict = false;
      ui().text(status,'opened',{count:active.version});
    }, panel.ownerDocument.activeElement === open);
  });

  save.addEventListener('click', () => {
    if (conflict || (imports.value && imports.value !== active?.id)) return;
    void run(async (pid, current) => {
      const name = title.value.trim();
      if (!name) throw versionError('missingTitle');
      const editorRows = editor.rows();
      if (editorRows.some(row => row.measurementVerified === false)) throw versionError('verifyMeasure');
      if (editorRows.some(row=>row.measurement?.document && row.measurement.document.projectId!==pid))
        throw versionError('invalidSnapshot');
      const formDraft = draftFingerprint(editorRows);
      const rows = normalizeEstimateImportRows(editorRows);
      if (!rows.length) throw versionError('emptyRows');
      const signature = JSON.stringify([name, rows]);
      if (pending?.signature === signature && pending.saved) return;
      if (pending?.signature !== signature) pending = {
        signature,
        args: { projectId: pid, importId: active?.id ?? pending?.args.importId ?? crypto.randomUUID(),
          operationId: crypto.randomUUID(), expectedVersion: active?.version ?? 0, title: name, rows },
      };
      const sent = pending.args;
      const saved = await saveEstimateImport(db, sent);
      if (!current()) return;
      if (saved?.project_id !== pid || saved.import_id !== sent.importId ||
          saved.version !== sent.expectedVersion + 1) throw versionError('saveUnconfirmed');
      active = { id: saved.import_id, version: saved.version, signature };
      cleanDraft = formDraft;
      if (approvalStatus) ui().clear(approvalStatus);
      pending.saved = true;
      ui().text(status,'saved',{count:saved.version});
      try {
        await refreshList(pid, current, active.id);
        if (current()) await refreshVersions(pid, current, active.id);
      } catch {
        if (current()) ui().text(status,'savedListUnavailable',{count:saved.version});
      }
    });
  });
  checkApproval?.addEventListener('click', () => {
    if (checkApproval.disabled) return;
    const selected = active;
    void run(async (pid, current) => {
      ui().text(approvalStatus,'approvalChecking');
      const { data, error } = await db.from('sbuild_estimate_import_version_approvals')
        .select('approved_at').eq('project_id', pid).eq('import_id', selected.id)
        .eq('version', selected.version).maybeSingle();
      if (!current()) return;
      if (error) {
        ui().text(approvalStatus,'approvalCheckFailed');
        return;
      }
      selected.approved = Boolean(data);
      ui().text(approvalStatus,selected.approved?'approvalApproved':'approvalNotApproved',{count:selected.version});
    });
  });
  approve?.addEventListener('click', () => {
    if (approve.disabled) return;
    const selected = active;
    let signature;
    try { signature = JSON.stringify([title.value.trim(), normalizeEstimateImportRows(editor.rows())]); }
    catch { signature = null; }
    if (signature !== selected.signature) {
      ui().text(approvalStatus,'approvalDraftEdited');
      return;
    }
    if (!selected.approvalOperation && !window.confirm(translate('approvalConfirm',{count:selected.version}))) return;
    selected.approvalOperation ??= crypto.randomUUID();
    void run(async (pid, current) => {
      ui().text(approvalStatus,'approvalSaving');
      const { data, error } = await db.rpc('sbuild_approve_estimate_import_version', {
        p_operation_id: selected.approvalOperation, p_project_id: pid, p_import_id: selected.id, p_version: selected.version,
      });
      if (!current()) return;
      if (error || data !== selected.approvalOperation) {
        ui().text(approvalStatus,'approvalUnconfirmed');
        return;
      }
      selected.approved = true;
      ui().text(approvalStatus,'approvalApproved',{count:selected.version});
    });
  });
  linkWork?.addEventListener('click', () => {
    if (linkWork.disabled) return;
    const selected = active;
    void run(async (pid,current) => {
      const args = { p_project_id: pid, p_import_id: selected.id, p_version: selected.version };
      linkWorkRows.replaceChildren();
      linkWorkVersion = selected;
      ui().text(linkWorkStatus, 'workLinkLoading');
      const { data, error } = await db.rpc('sbuild_review_approved_import_work_link',args);
      if (!current() || active !== selected) return;
      if (error || data?.project_id !== pid || data.import_id !== selected.id || data.version !== selected.version
          || !Array.isArray(data.rows)) {
        ui().text(linkWorkStatus, 'workLinkUnavailable');
        return;
      }
      let draftZones = [];
      if (!data.approved_at && data.is_latest && data.rows.some(item =>
          item.kind === 'work' && Array.isArray(item.candidates) && item.candidates.length === 0)) {
        const { data: zones, error: zoneError } = await db.from('sbuild_zones').select('id,name')
          .eq('project_id',pid).order('name').limit(500);
        if (!current() || active !== selected) return;
        if (!zoneError && Array.isArray(zones)) draftZones = zones;
      }
      const choices = new Map();
      ui().text(linkWorkStatus, 'workLinkVersion', { count:selected.version });
      for (const item of data.rows) {
        if (item.kind === 'material') continue;
        const label = document.createElement('label');
        label.textContent = item.label + ' · ' + item.quantity + ' ' + item.unit;
        linkWorkRows.append(label);
        if (data.approved_at) {
          const summary = document.createElement('span');
          summary.textContent = ' · прив’язаних звітів: ' + item.report_count;
          label.append(summary);
          continue;
        }
        if (item.kind !== 'work' || !Number.isSafeInteger(item.row_number) || !Array.isArray(item.candidates)) continue;
        const input = document.createElement('select');
        input.replaceChildren(new Option('Оберіть позицію',''), ...item.candidates.map(c=>
          new Option(c.description + (c.zone_name ? ' · ' + c.zone_name : '') + ' · ' + c.id.slice(-8), c.id)));
        label.append(input);
        choices.set(item.row_number,input);
        if (data.is_latest && !item.candidates.length && draftZones.length) {
          const draftFields = document.createElement('div');
          const zone = document.createElement('select');
          zone.setAttribute('aria-label','Зона нової чернетки: '+item.label);
          zone.replaceChildren(new Option('Оберіть зону',''),...draftZones.map(z=>new Option(z.name,z.id)));
          const makeDraft = document.createElement('button');
          makeDraft.type = 'button';
          makeDraft.textContent = 'Створити чернетку позиції';
          const reviewDraft = document.createElement('button');
          reviewDraft.type='button';
          reviewDraft.textContent='Підготувати погодження чернетки';
          const approvalFields=document.createElement('div');
          draftFields.append(zone,makeDraft,reviewDraft,approvalFields);
          linkWorkRows.append(draftFields);
          reviewDraft.onclick = () => {
            if (linkWork.disabled || active !== selected || linkWorkVersion !== selected) return;
            approvalFields.replaceChildren();
            const rowArgs={...args,p_row_number:item.row_number};
            void run(async (activePid,stillCurrent) => {
              if(activePid!==pid) return;
              const {data:draft,error}=await db.rpc('sbuild_read_import_work_draft',rowArgs);
              if(!stillCurrent()||active!==selected) return;
              if(error||!draft) {ui().plain(linkWorkStatus, 'Спочатку створіть чернетку цієї позиції.');return;}
              if(draft.status==='approved'){ui().plain(linkWorkStatus, 'Позицію погоджено. Повторно відкрийте зіставлення.');return;}
              if(draft.status!=='draft'||!Array.isArray(draft.candidates)||!draft.candidates.length) {
                ui().plain(linkWorkStatus, 'Немає погодженої позиції каталогу з тією самою одиницею.');
                return;
              }
              const catalogue=document.createElement('select');
              catalogue.setAttribute('aria-label','Каталог для чернетки: '+item.label);
              catalogue.append(new Option('Погоджена позиція каталогу',''),...draft.candidates.map(row=>new Option(row.title,row.id)));
              const reason=document.createElement('input');
              reason.setAttribute('aria-label','Підстава погодження: '+item.label);
              reason.maxLength=500;
              const approveDraft=document.createElement('button');
              approveDraft.type='button';
              approveDraft.textContent='Погодити позицію без ставок';
              approvalFields.append(catalogue,reason,approveDraft);
              approveDraft.onclick=()=>{
                if(linkWork.disabled||active!==selected||linkWorkVersion!==selected) return;
                const chosen=catalogue.value,note=reason.value.trim();
                if(!draft.candidates.some(row=>row.id===chosen)||!note){
                  ui().plain(linkWorkStatus, 'Виберіть позицію каталогу й вкажіть підставу.');
                  return;
                }
                if(!window.confirm('Погодити тільки плановий обсяг і каталог, не встановлюючи ставок або виплат?')) return;
                void run(async (activePid,currentApproval)=>{
                  if(activePid!==pid) return;
                  const {data:id,error:failed}=await db.rpc('sbuild_promote_import_work_draft',{
                    ...rowArgs,p_catalogue_id:chosen,p_reason:note,
                  });
                  if(!currentApproval()||active!==selected) return;
                  if(failed||id!==draft.id){ui().plain(linkWorkStatus, 'Не вдалося підтвердити погодження позиції.');return;}
                  approvalFields.replaceChildren();
                  ui().plain(linkWorkStatus, 'Позицію погоджено без ставок. Повторно відкрийте зіставлення.');
                });
              };
            });
          };
          makeDraft.onclick = () => {
            if (linkWork.disabled || active !== selected || linkWorkVersion !== selected) return;
            const zoneId = zone.value;
            if (!draftZones.some(z=>z.id===zoneId)) {
              ui().plain(linkWorkStatus, 'Спочатку виберіть зону цієї роботи.');
              return;
            }
            if (!window.confirm('Створити лише чернетку без ставок і затвердження?')) return;
            void run(async (activePid,stillCurrent) => {
              if (activePid !== pid) return;
              const { data: id, error: failed } = await db.rpc('sbuild_draft_approved_import_work', {
                ...args,p_row_number:item.row_number,p_zone_id:zoneId,
              });
              if (!stillCurrent() || active !== selected) return;
              if (failed || typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id)) {
                ui().plain(linkWorkStatus, 'Не вдалося підтвердити створення чернетки.');
                return;
              }
              zone.disabled = makeDraft.disabled = true;
              ui().plain(linkWorkStatus, 'Чернетку створено. Вона не діє у звітах без окремого погодження та прив’язки до каталогу.');
            });
          };
        }
      }
      if (data.approved_at) {
        if (data.rows.length) mountVersionTrace(linkWorkRows,db,args,
          ()=>scope()===pid && active===selected && linkWorkVersion===selected);
        return;
      }
      if (!data.is_latest || data.rows.some(row=>!['work','material'].includes(row.kind))) {
        ui().plain(linkWorkStatus, 'Потрібна остання погоджена версія з типом кожного рядка.');
        return;
      }
      const saveMap = document.createElement('button');
      saveMap.type = 'button';
      saveMap.textContent = 'Зберегти зіставлення';
      linkWorkRows.append(saveMap);
      saveMap.onclick = () => {
        if (linkWork.disabled || active !== selected || linkWorkVersion !== selected) return;
        const mapping = Object.fromEntries([...choices].map(([n,input])=>[n,input.value]));
        if (Object.values(mapping).some(id=>!id) || new Set(Object.values(mapping)).size !== choices.size) {
          ui().plain(linkWorkStatus, 'Виберіть для кожної роботи окрему затверджену позицію.');
          return;
        }
        if (!window.confirm('Підтвердити зіставлення з чинним кошторисом?')) return;
        void run(async (activePid,stillCurrent) => {
          if (activePid !== pid) return;
          const { data: saved, error: failed } = await db.rpc('sbuild_link_approved_import_work', { ...args, p_mapping:mapping });
          if (!stillCurrent() || active !== selected) return;
          if (failed || saved?.project_id !== pid || saved.import_id !== selected.id || saved.version !== selected.version) {
            ui().plain(linkWorkStatus, 'Не вдалося підтвердити відповідність позицій.');
            return;
          }
          linkWorkRows.replaceChildren();
          ui().plain(linkWorkStatus, 'Відповідність збережено. Нові звіти посилатимуться на цю версію.');
        });
      };
    });
  });
  controls();
  return { sync };
}
