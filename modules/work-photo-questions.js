import { localizedUi } from './app-language.js';
const roles = new Set(['owner','technical_director','commercial_director','foreman','brigadier','worker','accountant']);
const coordinate = value => Math.round(value * 10000) / 10000;

export function mountWorkPhotoQuestions({ sb,panel,image,getScope }) {
  const ui = localizedUi(panel.ownerDocument, 'photoQuestion');
  panel.innerHTML = `
    <h3 data-i18n="photoQuestion.title">Питання до приватного фото</h3>
    <label><span data-i18n="photoQuestion.marker">Позначка</span><select data-photo-mode><option value="point" data-i18n="photoQuestion.point">Точка</option><option value="rectangle" data-i18n="photoQuestion.rectangle">Прямокутник</option></select></label>
    <p data-i18n="photoQuestion.instructions">Натисніть на фото або введіть координати від 0 до 1. Для прямокутника позначте два протилежні кути.</p>
    <label>X<input data-photo-x type="number" min="0" max="1" step="any"></label>
    <label>Y<input data-photo-y type="number" min="0" max="1" step="any"></label>
    <label data-photo-rectangle hidden><span data-i18n="photoQuestion.width">Ширина</span><input data-photo-width type="number" min="0" max="1" step="any"></label>
    <label data-photo-rectangle hidden><span data-i18n="photoQuestion.height">Висота</span><input data-photo-height type="number" min="0" max="1" step="any"></label>
    <label><span data-i18n="photoQuestion.question">Питання</span><textarea data-photo-note maxlength="2000"></textarea></label>
    <button type="button" data-photo-save data-i18n="photoQuestion.add">Додати питання</button>
    <p role="status"></p><ol data-photo-questions></ol>
  `;
  for (const node of panel.querySelectorAll('[data-i18n]')) {
    ui.text(node, node.getAttribute('data-i18n').split('.')[1]);
  }
  const get = name => panel.querySelector('[data-photo-' + name + ']');
  const mode = get('mode'), x = get('x'), y = get('y'), width = get('width'), height = get('height');
  const note = get('note'), save = get('save'), list = get('questions'), status = panel.querySelector('[role=status]');
  const attempts = new Map();
  const parent = image.parentElement;
  const layer = document.createElement('div');
  layer.setAttribute('aria-hidden','true');
  Object.assign(layer.style,{ position:'absolute',pointerEvents:'none' });
  if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
  image.after(layer);
  let current = null, firstCorner = null, questions = [], pending = null;

  const enabled = scope => scope?.actor && scope.photoId && roles.has(scope.role);
  const scopeKey = scope => JSON.stringify([scope.actor,scope.role,scope.photoId]);
  function live(context) {
    const scope = getScope();
    return Boolean(context && current === context && enabled(scope) && scopeKey(scope) === scopeKey(context));
  }

  function renderMarkers() {
    layer.replaceChildren();
    const visible = live(current);
    layer.hidden = !visible;
    if (!visible) return;
    const left = image.offsetLeft, top = image.offsetTop;
    Object.assign(layer.style,{ left:left+'px',top:top+'px',width:image.clientWidth+'px',height:image.clientHeight+'px' });
    for (const [index,row] of questions.entries()) {
      const marker = document.createElement('span');
      marker.textContent = String(index + 1);
      Object.assign(marker.style,{ position:'absolute',left:Number(row.x)*100+'%',top:Number(row.y)*100+'%',
        color:'#fff',background:'#252522',border:'2px solid #f4bd52',lineHeight:'1.1',boxSizing:'border-box' });
      if (row.width != null && row.height != null) {
        Object.assign(marker.style,{ width:Number(row.width)*100+'%',height:Number(row.height)*100+'%',background:'transparent',
          textShadow:'0 0 3px #000' });
      }
      layer.append(marker);
    }
  }

  function clear() {
    firstCorner = null;
    x.value = y.value = width.value = height.value = note.value = '';
  }

  function reset() {
    current = pending = null;
    attempts.clear();
    questions = [];
    clear();
    list.replaceChildren();
    ui.clear(status);
    panel.hidden = true;
    renderMarkers();
  }

  async function refresh() {
    const scope = getScope();
    if (!enabled(scope)) { reset(); return; }
    if (current?.actor !== scope.actor) attempts.clear();
    if (!current || scopeKey(current) !== scopeKey(scope)) { clear(); pending = null; }
    const context = { actor:scope.actor,role:scope.role,photoId:scope.photoId };
    current = context;
    panel.hidden = false;
    questions = [];
    save.disabled = true;
    list.replaceChildren();
    renderMarkers();
    ui.text(status, 'loading');
    try {
      const { data,error } = await sb.from('sbuild_work_photo_questions')
        .select('id,photo_id,x,y,width,height,note,created_at').eq('photo_id',context.photoId)
        .order('created_at').order('id').limit(100);
      if (!live(context)) return;
      if (error) throw error;
      questions = (data || []).filter(row => row.photo_id === context.photoId);
      list.replaceChildren(...questions.map(row => {
        const item = document.createElement('li');
        item.textContent = row.note;
        return item;
      }));
      renderMarkers();
      if (questions.length) ui.clear(status);
      else ui.text(status, 'empty');
      save.disabled = false;
      return true;
    } catch {
      if (!live(context)) return;
      ui.text(status, 'error');
      return false;
    }
  }

  mode.onchange = () => {
    firstCorner = null;
    width.value = height.value = '';
    for (const field of panel.querySelectorAll('[data-photo-rectangle]')) field.hidden = mode.value !== 'rectangle';
  };
  const selectPoint = event => {
    if (!live(current)) return;
    const bounds = image.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const point = [event.clientX-bounds.left,event.clientY-bounds.top]
      .map((value,index) => coordinate(Math.min(1,Math.max(0,value/[bounds.width,bounds.height][index]))));
    if (mode.value === 'point') { [x.value,y.value] = point; return; }
    if (!firstCorner) {
      firstCorner = point;
      ui.text(status, 'corner');
      return;
    }
    [x.value,y.value] = firstCorner.map((value,index) => Math.min(value,point[index]));
    [width.value,height.value] = firstCorner.map((value,index) => coordinate(Math.abs(value-point[index])));
    firstCorner = null;
    ui.clear(status);
  };
  image.addEventListener('click',selectPoint);
  image.addEventListener('load',renderMarkers);
  const observer = new ResizeObserver(renderMarkers);
  observer.observe(image);

  save.onclick = async () => {
    const context = current;
    if (!live(context) || pending) return;
    const read = field => field.value === '' ? NaN : Number(field.value);
    const point = [read(x),read(y)];
    const rectangle = mode.value === 'rectangle' ? [read(width),read(height)] : [null,null];
    const text = note.value.replace(/\r\n/g,'\n').trim();
    if (point.some(value => !Number.isFinite(value) || value < 0 || value > 1)
      || rectangle.some((value,index) => value !== null && (!Number.isFinite(value) || value <= 0 || point[index]+value > 1))
      || !text || text.length > 2000) {
      ui.text(status, 'invalid');
      return;
    }
    const fingerprint = JSON.stringify([scopeKey(context),point,rectangle,text]);
    if (!attempts.has(fingerprint)) attempts.set(fingerprint,crypto.randomUUID());
    const id = attempts.get(fingerprint);
    const ticket = {};
    const fields = [mode,x,y,width,height,note];
    const submittedFields = fields.map(field => field.value);
    const submittedCorner = firstCorner;
    pending = ticket;
    save.disabled = true;
    try {
      const { data,error } = await sb.rpc('sbuild_add_work_photo_question',{
        p_question_id:id,p_photo_id:context.photoId,p_x:point[0],p_y:point[1],p_note:text,
        p_width:rectangle[0],p_height:rectangle[1],
      });
      if (error || data !== id) throw new Error('Unconfirmed');
      attempts.delete(fingerprint);
      if (!live(context)) return;
      if (firstCorner === submittedCorner && fields.every((field,index) => field.value === submittedFields[index])) clear();
      const refreshed = await refresh();
      if (refreshed !== undefined && pending === ticket && current && scopeKey(current) === scopeKey(context)) {
        ui.text(status, refreshed ? 'saved' : 'refresh');
      }
    } catch {
      if (live(context)) ui.text(status, 'retry');
    } finally {
      if (pending === ticket) { pending = null; save.disabled = false; }
    }
  };
  panel.addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.target.matches('input,select')) event.preventDefault();
  });
  reset();
  return { refresh,reset,destroy() {
    reset();
    observer.disconnect();
    image.removeEventListener('click',selectPoint);
    image.removeEventListener('load',renderMarkers);
    layer.remove();
  } };
}
