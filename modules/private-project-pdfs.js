import { getAppLanguage, localizedUi, translateAppText } from './app-language.js';
import { isStorageObjectPath, pdfPreviewBlob } from './upload-safety.js';

const bucket = 'sbuild-project-pdfs';
const unavailableRoom = 'unavailable-room';
const pageSize = 100;
const limit = 15 * 1024 * 1024;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const uuidFile = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.pdf$/i;
const internalRoles = new Set(['owner','foreman','technical_director','commercial_director','brigadier','worker','accountant']);

function eligibleRooms(scope) {
  return (scope.rooms || []).filter(room => room.kind === 'room' && room.project_id === scope.projectId && uuid.test(room.id));
}

function recognizedPath(value, projectId, roomId) {
  if (!isStorageObjectPath(value)) return false;
  const parts = value.split('/');
  return parts.length === 3 && parts[0] === projectId && parts[1] === (roomId || 'project') && uuidFile.test(parts[2]);
}

async function verifiedPdf(file) {
  if (!(file instanceof Blob) || file.size < 5 || file.size > limit) throw new Error('PDF size is invalid');
  return pdfPreviewBlob(file);
}

async function identicalPdf(expected, candidate) {
  if (candidate.size !== expected.size) return false;
  const [left,right] = await Promise.all([expected.arrayBuffer(),candidate.arrayBuffer()]);
  const candidateBytes = new Uint8Array(right);
  return new Uint8Array(left).every((value,index) => value === candidateBytes[index]);
}

export function mountPrivateProjectPdfs({ sb, panel, getScope, onOpen, localInput }) {
  panel.innerHTML = `
    <h3 data-i18n="privatePdf.title">Приватні PDF проєкту</h3>
    <fieldset data-pdf-upload hidden>
      <legend data-i18n="privatePdf.add">Додати PDF</legend>
      <label><span data-i18n="privatePdf.name">Назва документа</span><input data-pdf-title maxlength="200"></label>
      <label><span data-i18n="privatePdf.room">Приміщення</span><select data-pdf-room></select></label>
      <label><span data-i18n="privatePdf.file">Файл PDF</span><input type="file" accept="application/pdf,.pdf" data-pdf-file></label>
      <button type="button" data-pdf-register data-i18n="privatePdf.upload">Завантажити PDF</button>
      <button type="button" data-pdf-retry hidden data-i18n="privatePdf.retry">Повторити завантаження PDF</button>
    </fieldset>
    <p data-pdf-status role="status"></p>
    <button type="button" data-pdf-refresh-list hidden data-i18n="privatePdf.refreshList">Оновити список PDF</button>
    <ul data-pdf-list></ul>
    <button type="button" data-pdf-next hidden data-i18n="privatePdf.more">Показати більше PDF</button>
  `;
  const ui=localizedUi(panel.ownerDocument,'privatePdf');
  getAppLanguage(panel.ownerDocument)?.render();
  const upload = panel.querySelector('[data-pdf-upload]');
  const title = panel.querySelector('[data-pdf-title]');
  const room = panel.querySelector('[data-pdf-room]');
  const picker = panel.querySelector('[data-pdf-file]');
  const register = panel.querySelector('[data-pdf-register]');
  const retry = panel.querySelector('[data-pdf-retry]');
  const status = panel.querySelector('[data-pdf-status]');
  const list = panel.querySelector('[data-pdf-list]');
  const retryList = panel.querySelector('[data-pdf-refresh-list]');
  const nextPage = panel.querySelector('[data-pdf-next]');
  const attempts = new Map();
  let context = null;
  let openSequence = 0;
  localInput?.addEventListener('change', () => {
    if (localInput.files[0]) openSequence++;
  });

  function scope() {
    const value = getScope();
    return value?.actor && uuid.test(value.projectId) && internalRoles.has(value.role) ? value : null;
  }

  function current(expected, roomId = null, owner = false) {
    const next = scope();
    return context === expected && next?.actor === expected.actor && next.projectId === expected.projectId
      && (!owner || next.role === 'owner') && (!roomId || eligibleRooms(next).some(room => room.id === roomId));
  }

  function key(expected) {
    return JSON.stringify([expected.actor,expected.projectId]);
  }

  function renderUpload(expected) {
    upload.hidden = expected.role !== 'owner';
    if (upload.hidden) return;
    const pending = attempts.get(key(expected));
    title.disabled = room.disabled = picker.disabled = Boolean(pending);
    register.disabled = Boolean(pending) || room.value === unavailableRoom;
    retry.hidden = !pending;
    retry.disabled = !pending || pending.busy;
  }

  function suspend() {
    context = null;
    picker.value = title.value = '';
    room.replaceChildren();
    list.replaceChildren();
    ui.clear(status);
    upload.hidden = true;
    panel.hidden = true;
    nextPage.hidden = retryList.hidden = true;
  }

  function reset() {
    attempts.clear();
    suspend();
  }

  function renderDocument(row, expected) {
    const item = document.createElement('li');
    const location = expected.rooms.find(entry => entry.id === row.room_id)?.name;
    const label=panel.ownerDocument.createElement('span');
    if(location) ui.plain(label,location);
    else ui.text(label,'project');
    item.append(row.title + ' · ',label,' ');
    const open = document.createElement('button');
    open.type = 'button';
    ui.text(open,'open');
    let opening = false;
    open.onclick = async () => {
      if (opening || !current(expected,row.room_id)) return;
      opening = true;
      const sequence = ++openSequence;
      const activeOpen = () => sequence === openSequence && current(expected,row.room_id);
      const doc = panel.ownerDocument;
      if (doc.activeElement === open) open.setAttribute('aria-disabled', 'true');
      else open.disabled = true;
      try {
        const { data,error } = await sb.storage.from(bucket).download(row.storage_path);
        if (!activeOpen()) return;
        if (error) throw error;
        const blob = await verifiedPdf(data);
        if (blob.size !== Number(row.file_size)) throw new Error('PDF size does not match registration');
        if (!activeOpen()) return;
        const reader = await onOpen({ blob,id:row.id,projectId:row.project_id,roomId:row.room_id,title:row.title });
        if (activeOpen()) {
          if (doc.activeElement === open) reader?.focus?.();
          const failed = getAppLanguage(panel.ownerDocument)?.translate('privatePdf.openFailed')
            ?? translateAppText('uk', 'privatePdf.openFailed');
          if (status.textContent === failed) ui.clear(status);
        }
      } catch {
        if (activeOpen()) ui.text(status,'openFailed');
      } finally {
        opening = false;
        open.removeAttribute('aria-disabled');
        open.disabled = false;
      }
    };
    item.append(open);
    return item;
  }

  async function refresh() {
    const previous = context;
    const next = scope();
    context = null;
    list.replaceChildren();
    nextPage.hidden = retryList.hidden = true;
    ui.clear(status);
    panel.hidden = !next;
    upload.hidden = true;
    if (!next) {
      if (previous) reset();
      return;
    }
    if (previous && previous.actor !== next.actor) attempts.clear();
    const sameUploadScope = previous?.actor === next.actor && previous.projectId === next.projectId && previous.role === next.role;
    const expected = { actor:next.actor,role:next.role,projectId:next.projectId,rooms:eligibleRooms(next), cursor:null, loading:false,
      uploadScope: sameUploadScope ? previous.uploadScope : {} };
    context = expected;
    const previousRoom = previous?.actor === next.actor && previous.projectId === next.projectId ? room.value : '';
    if (!previous || previous.actor !== next.actor || previous.projectId !== next.projectId) picker.value = title.value = '';
    const entireProject=new Option('','');
    ui.text(entireProject,'project');
    room.replaceChildren(entireProject, ...expected.rooms.map(item => new Option(item.name,item.id)));
    if (expected.rooms.some(item => item.id === previousRoom)) room.value = previousRoom;
    else if (previousRoom) {
      const missing = new Option('', unavailableRoom, false, true);
      missing.disabled = true;
      ui.text(missing, 'chooseLocation');
      room.prepend(missing);
      room.value = unavailableRoom;
    }
    renderUpload(expected);
    const pending = attempts.get(key(expected));
    ui.text(status,pending?'resume':'loading');
    return loadPage(expected, false);
  }

  async function loadPage(expected, append) {
    if (!current(expected) || expected.loading || (append && !expected.cursor)) return;
    expected.loading = true;
    nextPage.disabled = true;
    try {
      let query = sb.from('sbuild_project_pdfs')
        .select('id,project_id,room_id,storage_path,title,file_size',{count:'exact'}).eq('project_id',expected.projectId);
      if (append) query = query.lt('id',expected.cursor);
      const { data,count,error } = await query.order('id',{ ascending:false }).limit(pageSize);
      if (!current(expected)) return;
      if (error || !Array.isArray(data)) throw new Error('Unconfirmed document list');
      const lastId = data.at(-1)?.id;
      if (data.length && (!uuid.test(lastId) || append && data.some(row => !uuid.test(row.id) || row.id >= expected.cursor))
          || !data.length && Number.isSafeInteger(count) && count > 0) {
        expected.cursor = null;
        nextPage.hidden = true;
        throw new Error('Unconfirmed catalog cursor');
      }
      // A backend row cap can shorten a page before the end. A trustworthy
      // exact count applies to this scoped query; otherwise wait for an empty page.
      const exactCount = Number.isSafeInteger(count) && count >= data.length;
      const hasMore = data.length > 0 && (!exactCount || count > data.length);
      const rows = data.filter(row => row.project_id === expected.projectId && uuid.test(row.id) && typeof row.title === 'string'
        && (!row.room_id || expected.rooms.some(item => item.id === row.room_id))
        && recognizedPath(row.storage_path,row.project_id,row.room_id)
        && Number(row.file_size) >= 5 && Number(row.file_size) <= limit);
      list.append(...rows.map(row => renderDocument(row,expected)));
      expected.cursor = hasMore ? lastId : null;
      nextPage.hidden = !expected.cursor;
      if (!attempts.has(key(expected))) {
        if(list.childElementCount) ui.clear(status);
        else ui.text(status,expected.cursor ? 'emptyPage' : 'empty');
      }
      retryList.hidden = true;
      return true;
    } catch {
      if (current(expected)) {
        retryList.hidden = false;
        ui.text(status,'loadFailed');
      }
      return false;
    } finally {
      expected.loading = false;
      if (current(expected)) nextPage.disabled = false;
    }
  }

  retryList.onclick = () => {
    if (context && current(context) && !context.loading) return refresh();
  };

  nextPage.onclick = () => {
    if (context) void loadPage(context,true);
  };

  async function send(expected, attempt) {
    const identity = key(expected);
    if (attempt.busy || !current(expected,attempt.roomId,true)) return;
    attempt.busy = true;
    renderUpload(expected);
    ui.text(status,'uploading');
    try {
      const storage = sb.storage.from(bucket);
      if (!attempt.uploaded) {
        let uploaded = false;
        try {
          const { error } = await storage.upload(attempt.path,attempt.blob, {
            upsert:false,contentType:'application/pdf',cacheControl:'0',
          });
          uploaded = !error;
        } catch {}
        if (attempts.get(identity) !== attempt) return;
        if (!uploaded) {
          if (!current(expected,attempt.roomId,true)) return;
          const { data,error } = await storage.download(attempt.path);
          if (error || !await identicalPdf(attempt.blob,await verifiedPdf(data))) throw new Error('Unverified existing object');
        }
        attempt.uploaded = true;
      }
      if (!current(expected,attempt.roomId,true) || attempts.get(identity) !== attempt) return;
      const { data,error } = await sb.rpc('sbuild_register_project_pdf', {
        p_project_id:expected.projectId,p_room_id:attempt.roomId,p_storage_path:attempt.path,p_title:attempt.title,
      });
      if (error || typeof data !== 'string' || !uuid.test(data)) throw new Error('Unconfirmed registration');
      if (attempts.get(identity) !== attempt) return;
      attempts.delete(identity);
      const visible = context;
      // A same-project list refresh replaces context, not the locked upload.
      if (!visible || key(visible) !== identity || !current(visible,null,true)) return;
      title.value = picker.value = '';
      const reading = refresh();
      const refreshed = context;
      const listed = await reading;
      if (refreshed && key(refreshed) === identity && current(refreshed,null,true)) {
        ui.text(status,listed ? 'registered' : 'registeredLoadFailed');
      }
    } catch {
      if (current(expected,attempt.roomId,true)) ui.text(status,'unconfirmed');
    } finally {
      attempt.busy = false;
      if (context?.actor === expected.actor && context.projectId === expected.projectId) renderUpload(context);
    }
  }

  room.addEventListener('change', () => {
    if (context) renderUpload(context);
  });

  register.onclick = async () => {
    const expected = context;
    if (!expected || room.value === unavailableRoom || !current(expected,null,true) || attempts.has(key(expected))) return;
    const chosenRoom = room.value || null;
    const cleanTitle = title.value.trim();
    const file = picker.files[0];
    if (!file || !cleanTitle || cleanTitle.length > 200 || file.type && file.type !== 'application/pdf'
      && !(file.type === 'application/octet-stream' && /\.pdf$/i.test(file.name))
      || !current(expected,chosenRoom,true)) {
      ui.text(status,'input');
      return;
    }
    const stillSelected = () => context?.uploadScope === expected.uploadScope &&
      current(context,chosenRoom,true) && picker.files[0] === file
      && (room.value || null) === chosenRoom && title.value.trim() === cleanTitle;
    let blob;
    try { blob = await verifiedPdf(file); } catch {
      if (stillSelected()) ui.text(status,'invalid');
      return;
    }
    if (!stillSelected() || attempts.has(key(expected))) return;
    const path = expected.projectId + '/' + (chosenRoom || 'project') + '/' + crypto.randomUUID() + '.pdf';
    const attempt = { roomId:chosenRoom,title:cleanTitle,path,blob,uploaded:false,busy:false };
    attempts.set(key(expected),attempt);
    await send(context,attempt);
  };

  retry.onclick = () => {
    if (!context) return;
    const attempt = attempts.get(key(context));
    if (attempt) void send(context,attempt);
  };
  panel.addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.target.matches('input,select')) event.preventDefault();
  });
  reset();
  return { refresh,reset,suspend };
}
