import { isStorageObjectPath, pdfPreviewBlob } from './upload-safety.js';

const bucket = 'sbuild-project-pdfs';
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

export function mountPrivateProjectPdfs({ sb, panel, getScope, onOpen }) {
  panel.innerHTML = `
    <h3>Приватні PDF проєкту</h3>
    <fieldset data-pdf-upload hidden>
      <legend>Додати PDF</legend>
      <label>Назва документа<input data-pdf-title maxlength="200"></label>
      <label>Приміщення<select data-pdf-room></select></label>
      <label>Файл PDF<input type="file" accept="application/pdf,.pdf" data-pdf-file></label>
      <button type="button" data-pdf-register>Завантажити PDF</button>
      <button type="button" data-pdf-retry hidden>Повторити завантаження PDF</button>
    </fieldset>
    <p data-pdf-status role="status"></p>
    <ul data-pdf-list></ul>
    <button type="button" data-pdf-next hidden>Показати більше PDF</button>
  `;
  const upload = panel.querySelector('[data-pdf-upload]');
  const title = panel.querySelector('[data-pdf-title]');
  const room = panel.querySelector('[data-pdf-room]');
  const picker = panel.querySelector('[data-pdf-file]');
  const register = panel.querySelector('[data-pdf-register]');
  const retry = panel.querySelector('[data-pdf-retry]');
  const status = panel.querySelector('[data-pdf-status]');
  const list = panel.querySelector('[data-pdf-list]');
  const nextPage = panel.querySelector('[data-pdf-next]');
  const attempts = new Map();
  let context = null;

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
    title.disabled = room.disabled = picker.disabled = register.disabled = Boolean(pending);
    retry.hidden = !pending;
    retry.disabled = !pending || pending.busy;
  }

  function suspend() {
    context = null;
    picker.value = title.value = '';
    room.replaceChildren();
    list.replaceChildren();
    status.textContent = '';
    upload.hidden = true;
    panel.hidden = true;
    nextPage.hidden = true;
  }

  function reset() {
    attempts.clear();
    suspend();
  }

  function renderDocument(row, expected) {
    const item = document.createElement('li');
    const location = expected.rooms.find(entry => entry.id === row.room_id)?.name || 'Об’єкт загалом';
    item.textContent = row.title + ' · ' + location + ' ';
    const open = document.createElement('button');
    open.type = 'button';
    open.textContent = 'Відкрити PDF';
    open.onclick = async () => {
      if (!current(expected,row.room_id)) return;
      open.disabled = true;
      try {
        const { data,error } = await sb.storage.from(bucket).download(row.storage_path);
        if (!current(expected,row.room_id)) return;
        if (error) throw error;
        const blob = await verifiedPdf(data);
        if (blob.size !== Number(row.file_size)) throw new Error('PDF size does not match registration');
        if (!current(expected,row.room_id)) return;
        await onOpen({ blob,id:row.id,projectId:row.project_id,roomId:row.room_id,title:row.title });
      } catch {
        if (current(expected,row.room_id)) status.textContent = 'Не вдалося відкрити підтверджений PDF.';
      } finally {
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
    nextPage.hidden = true;
    status.textContent = '';
    panel.hidden = !next;
    upload.hidden = true;
    if (!next) {
      if (previous) reset();
      return;
    }
    if (previous && previous.actor !== next.actor) attempts.clear();
    const expected = { actor:next.actor,role:next.role,projectId:next.projectId,rooms:eligibleRooms(next), cursor:null, loading:false };
    context = expected;
    const previousRoom = previous?.actor === next.actor && previous.projectId === next.projectId ? room.value : '';
    if (!previous || previous.actor !== next.actor || previous.projectId !== next.projectId) picker.value = title.value = '';
    room.replaceChildren(new Option('Об’єкт загалом',''), ...expected.rooms.map(item => new Option(item.name,item.id)));
    if (expected.rooms.some(item => item.id === previousRoom)) room.value = previousRoom;
    renderUpload(expected);
    const pending = attempts.get(key(expected));
    status.textContent = pending ? 'Є незавершене завантаження PDF. Повторіть той самий запис.' : 'Завантажуємо список PDF…';
    await loadPage(expected, false);
  }

  async function loadPage(expected, append) {
    if (!current(expected) || expected.loading || (append && !expected.cursor)) return;
    expected.loading = true;
    nextPage.disabled = true;
    try {
      let query = sb.from('sbuild_project_pdfs')
        .select('id,project_id,room_id,storage_path,title,file_size').eq('project_id',expected.projectId);
      if (append) query = query.lt('id',expected.cursor);
      const { data,error } = await query.order('id',{ ascending:false }).limit(pageSize);
      if (!current(expected)) return;
      if (error || !Array.isArray(data)) throw new Error('Unconfirmed document list');
      const rows = data.filter(row => row.project_id === expected.projectId && uuid.test(row.id) && typeof row.title === 'string'
        && (!row.room_id || expected.rooms.some(item => item.id === row.room_id))
        && recognizedPath(row.storage_path,row.project_id,row.room_id)
        && Number(row.file_size) >= 5 && Number(row.file_size) <= limit);
      list.append(...rows.map(row => renderDocument(row,expected)));
      const lastId = data.at(-1)?.id;
      expected.cursor = data.length === pageSize && uuid.test(lastId) && (!expected.cursor || lastId < expected.cursor)
        ? lastId : null;
      nextPage.hidden = !expected.cursor;
      if (!attempts.has(key(expected))) status.textContent = list.childElementCount ? ''
        : expected.cursor ? 'На цій сторінці немає доступних PDF.' : 'Збережених PDF ще немає.';
    } catch {
      if (current(expected)) status.textContent = 'Не вдалося завантажити список приватних PDF.';
    } finally {
      expected.loading = false;
      if (current(expected)) nextPage.disabled = false;
    }
  }

  nextPage.onclick = () => {
    if (context) void loadPage(context,true);
  };

  async function send(expected, attempt) {
    const identity = key(expected);
    if (attempt.busy || !current(expected,attempt.roomId,true)) return;
    attempt.busy = true;
    renderUpload(expected);
    status.textContent = 'Завантажуємо приватний PDF…';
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
      if (!current(expected,attempt.roomId,true)) return;
      title.value = picker.value = '';
      await refresh();
      if (context?.actor === expected.actor && context.projectId === expected.projectId) {
        status.textContent = 'Приватний PDF зареєстровано.';
      }
    } catch {
      if (current(expected,attempt.roomId,true)) status.textContent = 'Не вдалося підтвердити PDF. Повторіть завантаження.';
    } finally {
      attempt.busy = false;
      if (context?.actor === expected.actor && context.projectId === expected.projectId) renderUpload(context);
    }
  }

  register.onclick = async () => {
    const expected = context;
    if (!expected || !current(expected,null,true) || attempts.has(key(expected))) return;
    const chosenRoom = room.value || null;
    const cleanTitle = title.value.trim();
    const file = picker.files[0];
    if (!file || !cleanTitle || cleanTitle.length > 200 || file.type && file.type !== 'application/pdf'
      || !current(expected,chosenRoom,true)) {
      status.textContent = 'Оберіть доступне приміщення, назву й файл PDF до 15 МіБ.';
      return;
    }
    let blob;
    try { blob = await verifiedPdf(file); } catch {
      if (current(expected,chosenRoom,true)) status.textContent = 'Оберіть дійсний файл PDF до 15 МіБ.';
      return;
    }
    if (!current(expected,chosenRoom,true) || attempts.has(key(expected))) return;
    const path = expected.projectId + '/' + (chosenRoom || 'project') + '/' + crypto.randomUUID() + '.pdf';
    const attempt = { roomId:chosenRoom,title:cleanTitle,path,blob,uploaded:false,busy:false };
    attempts.set(key(expected),attempt);
    await send(expected,attempt);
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
