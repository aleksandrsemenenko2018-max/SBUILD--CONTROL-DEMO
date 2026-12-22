import { getAppLanguage, localizedUi } from './app-language.js';

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const internalRoles = new Set(['owner','foreman','technical_director','commercial_director','brigadier','worker','accountant']);
const editorRoles = new Set(['owner', 'foreman']);
const coordinateScale = 1_000_000;
const readLimit = 150;
const fields = 'id,pdf_id,page_number,x,y,width,height,note,zone_id';

function grid(value) {
  return Math.round(value * coordinateScale);
}

export function normalizePdfPoint(rect, clientX, clientY) {
  if (![rect?.left, rect?.top, rect?.width, rect?.height, clientX, clientY].every(Number.isFinite) ||
      rect.width <= 0 || rect.height <= 0) return null;
  const x = (clientX - rect.left) / rect.width;
  const y = (clientY - rect.top) / rect.height;
  if (x < 0 || x > 1 || y < 0 || y > 1) return null;
  return { x: grid(x) / coordinateScale, y: grid(y) / coordinateScale };
}

export function pdfRemarkGeometry(first, second) {
  if (!first || ![first, ...(second ? [second] : [])].every(point =>
    [point.x, point.y].every(value => Number.isFinite(value) && value >= 0 && value <= 1))) return null;
  if (!second) return { x: grid(first.x) / coordinateScale, y: grid(first.y) / coordinateScale, width: null, height: null };
  const [x1, x2] = [grid(first.x), grid(second.x)].sort((left, right) => left - right);
  const [y1, y2] = [grid(first.y), grid(second.y)].sort((left, right) => left - right);
  if (x1 === x2 || y1 === y2) return null;
  return { x: x1 / coordinateScale, y: y1 / coordinateScale,
    width: (x2 - x1) / coordinateScale, height: (y2 - y1) / coordinateScale };
}

function coordinate(value) {
  if ((typeof value === 'number' || typeof value === 'string' && value.trim() !== '') &&
      Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= 1) return Number(value);
  return null;
}

function readRemark(row, pdfId, page) {
  if (!uuid.test(row?.id) || row.pdf_id !== pdfId || row.page_number !== page ||
      typeof row.note !== 'string' || !row.note.trim() || (row.zone_id != null && !uuid.test(row.zone_id))) return null;
  const x = coordinate(row.x);
  const y = coordinate(row.y);
  if (x === null || y === null) return null;
  const remark = { id: row.id, x, y, width: null, height: null, note: row.note, zoneId: row.zone_id ?? null };
  if (row.width == null && row.height == null) return remark;
  const width = coordinate(row.width);
  const height = coordinate(row.height);
  if (!width || !height || grid(x) + grid(width) > coordinateScale || grid(y) + grid(height) > coordinateScale) return null;
  return { ...remark, width, height };
}

export async function readPdfRemarks(db, { pdfId, page }, isCurrent = () => true) {
  if (!uuid.test(pdfId) || !Number.isSafeInteger(page) || page < 1) return [];
  let cursor;
  const rows = [];
  while (isCurrent()) {
    let query = db.from('sbuild_project_pdf_remarks').select(fields)
      .eq('pdf_id', pdfId).eq('page_number', page).order('id').limit(readLimit);
    if (cursor) query = query.gt('id', cursor);
    const { data, error } = await query;
    if (!isCurrent()) return [];
    if (error || !Array.isArray(data)) throw new Error('PDF remarks unavailable');
    for (const row of data) {
      const remark = readRemark(row, pdfId, page);
      if (remark) rows.push(remark);
    }
    if (data.length < readLimit) return rows;
    const lastId = data.at(-1)?.id;
    if (!uuid.test(lastId) || (cursor && lastId <= cursor)) throw new Error('PDF remark cursor did not advance');
    cursor = lastId;
  }
  return [];
}

export function mountProjectPdfRemarks({ db, panel, getScope }) {
  const document = panel.ownerDocument;
  panel.innerHTML = `
    <h3 data-i18n="pdfRemarks.title">Зауваження до креслення</h3>
    <fieldset data-remark-editor hidden>
      <legend data-i18n="pdfRemarks.new">Нове зауваження</legend>
      <label><span data-i18n="pdfRemarks.mark">Позначка</span><select data-remark-kind><option value="point" data-i18n="pdfRemarks.point">Точка</option><option value="area" data-i18n="pdfRemarks.area">Прямокутник</option></select></label>
      <button type="button" data-remark-place aria-pressed="false" data-i18n="pdfRemarks.place">Позначити на сторінці</button>
      <label><span data-i18n="pdfRemarks.zone">Зона</span><select data-remark-zone></select></label>
      <label><span data-i18n="pdfRemarks.note">Зауваження</span><textarea data-remark-note maxlength="2000"></textarea></label>
      <button type="button" data-remark-save data-i18n="pdfRemarks.save">Зберегти зауваження</button>
    </fieldset>
    <button type="button" data-remark-retry hidden data-i18n="pdfRemarks.retry">Повторити збереження</button>
    <p data-remark-status role="status"></p>
    <ol data-remark-list></ol>
  `;
  const ui = localizedUi(document, 'pdfRemarks');
  getAppLanguage(document)?.render();
  const find = marker => panel.querySelector('[data-remark-' + marker + ']');
  const editor = find('editor');
  const kind = find('kind');
  const place = find('place');
  const zone = find('zone');
  const note = find('note');
  const save = find('save');
  const retry = find('retry');
  const status = find('status');
  const list = find('list');
  const attempts = new Map();
  let context;
  let lastActor;
  let loadRequest = 0;
  let placement = false;
  let cursor;
  let corner;
  let draft;
  let rendered = [];

  function access() {
    const scope = getScope();
    return scope?.actor && uuid.test(scope.projectId) && internalRoles.has(scope.role) ? scope : null;
  }

  function zones(scope) {
    return (scope.zones ?? []).filter(item => item.project_id === scope.projectId &&
      uuid.test(item.id) && typeof item.name === 'string');
  }

  function current(expected, edit = false) {
    const live = access();
    return expected && expected === context && live?.actor === expected.actor &&
      live.projectId === expected.projectId && live.role === expected.role &&
      expected.frame.isConnected && (!edit || editorRoles.has(live.role));
  }

  function key(expected) {
    return JSON.stringify([expected.actor, expected.projectId, expected.pdfId, expected.page]);
  }

  function paint(expected) {
    expected.overlay.replaceChildren();
    const marks = [...rendered, ...(draft ? [{ ...draft, temporary: true }] : []),
      ...(corner ? [{ ...corner, temporary: true }] : []),
      ...(cursor ? [{ ...cursor, temporary: true, keyboardCursor: true }] : [])];
    const labels = new Map(zones(access()).map(zone => [zone.id, zone.name]));
    for (const item of marks) {
      const mark = document.createElement('span');
      Object.assign(mark.style, {
        position: 'absolute', left: item.x * 100 + '%', top: item.y * 100 + '%',
        boxSizing: 'border-box', border: '2px solid ' + (item.temporary ? '#e7b85f' : '#b64235'),
        backgroundColor: item.temporary ? '#e7b85f38' : '#b6423538',
      });
      if (item.keyboardCursor) mark.style.outline = '2px dashed #181818';
      if (item.width != null) {
        mark.style.width = item.width * 100 + '%';
        mark.style.height = item.height * 100 + '%';
        const name = labels.get(item.zoneId);
        if (name && !item.temporary) {
          const label = document.createElement('small');
          label.textContent = name;
          label.title = name;
          Object.assign(label.style, {
            display: 'block', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis',
            whiteSpace: 'nowrap', padding: '1px 3px', color: '#fff', backgroundColor: '#342521',
          });
          mark.dataset.pdfZoneBoundary = '';
          mark.append(label);
        }
      } else {
        mark.style.width = mark.style.height = '12px';
        mark.style.borderRadius = '50%';
        mark.style.transform = 'translate(-50%, -50%)';
      }
      expected.overlay.append(mark);
    }
  }

  function renderRows(expected) {
    const labels = new Map(zones(access()).map(item => [item.id, item.name]));
    list.replaceChildren(...rendered.map(item => {
      const line = document.createElement('li');
      const name = labels.get(item.zoneId);
      line.textContent = name ? name + ' · ' + item.note : item.note;
      return line;
    }));
    paint(expected);
  }

  function controlState(expected) {
    const editable = current(expected, true);
    const pending = editable ? attempts.get(key(expected)) : null;
    editor.hidden = !editable;
    editor.disabled = Boolean(pending);
    retry.hidden = !pending;
    retry.disabled = !pending || pending.busy;
    save.disabled = !editable || !draft || !note.value.trim() || Boolean(pending);
    place.setAttribute('aria-pressed', String(placement));
  }

  async function refresh(expected = context) {
    if (!current(expected)) return;
    const request = ++loadRequest;
    const unchanged = () => current(expected) && request === loadRequest;
    ui.text(status, 'loading');
    try {
      const rows = await readPdfRemarks(db, expected, unchanged);
      if (!unchanged()) return;
      rendered = rows;
      renderRows(expected);
      if (attempts.has(key(expected))) ui.text(status, 'pending');
      else if (rows.length) ui.clear(status);
      else ui.text(status, 'empty');
    } catch {
      if (unchanged()) ui.text(status, 'loadFailed');
    }
  }

  function clearPlacement() {
    placement = false;
    cursor = corner = draft = null;
  }

  function detach() {
    loadRequest++;
    if (context) {
      context.frame.removeEventListener('click', pick);
      context.overlay.remove();
      if (context.positionChanged && context.frame.style.position === 'relative') {
        context.frame.style.position = context.originalPosition;
      }
    }
    context = undefined;
    rendered = [];
    clearPlacement();
    kind.value = 'point';
    zone.replaceChildren();
    note.value = '';
    ui.clear(status);
    list.replaceChildren();
    panel.hidden = true;
    controlState(null);
  }

  function reset() {
    detach();
    attempts.clear();
    lastActor = undefined;
  }

  function attach({ frame, page, pdfId, projectId } = {}) {
    detach();
    const next = access();
    if (!next || !frame?.isConnected || frame.ownerDocument !== document ||
        projectId && next.projectId !== projectId || !Number.isSafeInteger(page) || page < 1 || !uuid.test(pdfId)) return;
    if (lastActor !== next.actor) attempts.clear();
    lastActor = next.actor;
    const overlay = document.createElement('div');
    overlay.setAttribute('aria-hidden', 'true');
    overlay.dataset.pdfRemarkOverlay = '';
    Object.assign(overlay.style, { position: 'absolute', inset: '0', overflow: 'hidden', pointerEvents: 'none' });
    const originalPosition = frame.style.position;
    const positionChanged = document.defaultView.getComputedStyle(frame).position === 'static';
    if (positionChanged) frame.style.position = 'relative';
    frame.append(overlay);
    frame.addEventListener('click', pick);
    context = { actor: next.actor, role: next.role, projectId: next.projectId,
      pdfId, page, frame, overlay, originalPosition, positionChanged };
    const noZone = new Option('', '');
    ui.text(noZone, 'noZone');
    zone.replaceChildren(noZone, ...zones(next).map(item => new Option(item.name, item.id)));
    const pending = attempts.get(key(context));
    if (pending) {
      draft = pending.geometry;
      note.value = pending.payload.p_note;
      zone.value = pending.payload.p_zone_id ?? '';
      kind.value = draft.width == null ? 'point' : 'area';
      paint(context);
    }
    panel.hidden = false;
    controlState(context);
    return refresh(context);
  }

  function canPlace(expected) {
    return placement && current(expected, true) && !attempts.has(key(expected));
  }
  function announceCursor() {
    const part = kind.value === 'point' ? 'Point' : corner ? 'Second' : 'First';
    ui.text(status, 'keyboard' + part, { x:Math.round(cursor.x * 100), y:Math.round(cursor.y * 100) });
  }
  function selectPoint(expected, point) {
    if (kind.value === 'area' && !corner) {
      corner = point;
      if (cursor) announceCursor(); else ui.text(status, 'opposite');
    } else {
      draft = pdfRemarkGeometry(point, corner);
      if (!draft) {
        ui.text(status, 'cornerInvalid');
        return;
      }
      cursor = corner = null;
      placement = false;
      ui.text(status, 'selected');
    }
    paint(expected);
    controlState(expected);
  }
  function pick(event) {
    if (event.target.closest?.('#drawingPagePreview svg')) return;
    const expected = context;
    if (!canPlace(expected)) return;
    const point = normalizePdfPoint(expected.frame.getBoundingClientRect(), event.clientX, event.clientY);
    if (!point) return;
    cursor = null;
    selectPoint(expected, point);
  }
  place.onclick = event => {
    if (!current(context, true) || attempts.has(key(context))) return;
    const wasPlacing = placement;
    clearPlacement();
    placement = !wasPlacing;
    if (placement && event.detail === 0) {
      cursor = { x:.5, y:.5 };
      announceCursor();
    } else if (placement) ui.text(status, kind.value === 'area' ? 'firstCorner' : 'pickPoint');
    else ui.clear(status);
    paint(context);
    controlState(context);
  };
  place.onkeydown = event => {
    if (!canPlace(context)) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      clearPlacement();
      ui.clear(status);
      paint(context);
      controlState(context);
      return;
    }
    const directions = { ArrowLeft:[-1,0], ArrowRight:[1,0], ArrowUp:[0,-1], ArrowDown:[0,1] };
    if (Object.hasOwn(directions, event.key)) {
      event.preventDefault();
      const [dx,dy] = directions[event.key];
      const move = (value, delta) => Math.max(0, Math.min(1, (grid(value) + delta * 20000) / coordinateScale));
      cursor = { x:move(cursor?.x ?? .5, dx), y:move(cursor?.y ?? .5, dy) };
      announceCursor();
      paint(context);
    } else if (event.key === 'Enter' && cursor) {
      event.preventDefault();
      if (!event.repeat) selectPoint(context, cursor);
    }
  };
  kind.onchange = () => {
    if (!current(context, true) || attempts.has(key(context))) return;
    clearPlacement();
    ui.clear(status);
    paint(context);
    controlState(context);
  };
  note.oninput = () => controlState(context);

  async function send(expected, attempt) {
    if (!current(expected, true) || attempt.busy || (attempt.payload.p_zone_id &&
      !zones(access()).some(item => item.id === attempt.payload.p_zone_id))) return;
    const identity = key(expected);
    attempt.busy = true;
    controlState(expected);
    ui.text(status, 'saving');
    let acknowledged = false;
    try {
      const { data, error } = await db.rpc('sbuild_add_project_pdf_remark', attempt.payload);
      acknowledged = !error && data === attempt.payload.p_remark_id;
    } catch {
      // The RPC may have completed before the response was lost.
    } finally {
      attempt.busy = false;
      if (attempts.get(identity) !== attempt) return;
      if (acknowledged) attempts.delete(identity);
      const active = context;
      if (!current(active, true) || key(active) !== identity) return;
      if (acknowledged) {
        note.value = '';
        zone.value = '';
        clearPlacement();
        paint(active);
        controlState(active);
        await refresh(active);
      } else {
        controlState(active);
        ui.text(status, 'unconfirmed');
      }
    }
  }

  save.onclick = () => {
    const expected = context;
    if (!current(expected, true) || !draft || attempts.has(key(expected))) return;
    const text = note.value.replaceAll('\r\n', '\n').trim();
    const zoneId = zone.value || null;
    if (!text || text.length > 2000 || /[\x00-\x08\x0b-\x1f\x7f-\x9f]/.test(text)) {
      ui.text(status, 'invalidNote');
      return;
    }
    if (zoneId && !zones(access()).some(item => item.id === zoneId)) return;
    const { x, y, width, height } = draft;
    const attempt = { geometry: draft, busy: false, payload: {
      p_remark_id: document.defaultView.crypto.randomUUID(), p_pdf_id: expected.pdfId, p_page_number: expected.page,
      p_x: x, p_y: y, p_width: width, p_height: height, p_note: text, p_zone_id: zoneId,
    } };
    attempts.set(key(expected), attempt);
    void send(expected, attempt);
  };

  retry.onclick = () => {
    if (!current(context, true)) return;
    const attempt = attempts.get(key(context));
    if (attempt) void send(context, attempt);
  };
  reset();
  return { attach, detach, reset, refresh };
}
