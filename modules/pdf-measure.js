// All measurements use PDF user coordinates. Display pixels never define a metre.
const distance = ([x,y], [u,v]) => Math.hypot(u-x,v-y);
const cross = ([x,y], [u,v], [a,b]) => (u-x)*(b-y) - (v-y)*(a-x);
const rounded = value => Math.round(value * 1e6) / 1e6;
const coordinates = points => points.map(p => p.map(rounded).join(',')).join(' → ');

function intersects(a,b,c,d) {
  for (const i of [0,1]) {
    if (Math.max(a[i],b[i]) < Math.min(c[i],d[i]) ||
        Math.max(c[i],d[i]) < Math.min(a[i],b[i])) return false;
  }
  return cross(a,b,c)*cross(a,b,d) <= 0 && cross(c,d,a)*cross(c,d,b) <= 0;
}

function area(points) {
  const n = points.length;
  let sum = 0;
  for (let i=0; i<n; i++) {
    const a = points[i], b = points[(i+1)%n];
    if (!distance(a,b)) return 0;
    for (let j=i+2; j<n; j++) {
      if (i===0 && j===n-1) continue;
      if (intersects(a,b,points[j],points[(j+1)%n])) return 0;
    }
    sum += cross(points[0],a,b);
  }
  return Math.abs(sum)/2;
}

export function mountPdfMeasure({file, page, viewport, frame, append, marks, nextId}) {
  const canvas = frame.querySelector('canvas');
  const panel = document.createElement('details');
  panel.id = 'pdfMeasure';
  panel.innerHTML = `
    <summary>Виміряти на кресленні</summary>
    <p>Лише для плоского креслення з єдиним масштабом. Для фото з перспективою потрібен випрямлений план з відомим розміром.</p>
    <label>Відомий відрізок, м<input name="length" type="number" min="0" step="any"></label>
    <button type="button" name="scale">Підтвердити масштаб</button>
    <button type="button" name="reset">Новий масштаб</button>
    <label>Вимір<select name="mode">
      <option value="line">Відрізок · м.п.</option>
      <option value="area">Контур · м²</option>
      <option value="volume">Контур із глибиною · м³</option>
    </select></label>
    <label>Назва позиції<input name="label" maxlength="120"></label>
    <div hidden data-depth>
      <label>Глибина або товщина, м<input name="depth" type="number" min="0" step="any"></label>
      <label><input type="checkbox" name="depthOK"> Підтверджую глибину або товщину</label>
    </div>
    <button type="button" name="undo">Скасувати точку</button>
    <button type="button" name="rotate">Повернути на 90°</button>
    <label>Збільшення<select name="zoom"><option value="1">100%</option><option value="1.5">150%</option><option value="2">200%</option></select></label>
    <p role="status"></p>
    <label><input type="checkbox" name="verified"> Підтверджую цей вимір</label>
    <button type="button" name="add">До чернетки кошторису</button>
    <p data-added></p>`;
  const control = name => panel.querySelector('[name="'+name+'"]');
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox', '0 0 '+canvas.width+' '+canvas.height);
  svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;cursor:crosshair';
  const scroll = document.createElement('div');
  scroll.style.overflow = 'auto';
  const stage = document.createElement('div');
  frame.before(panel,scroll);
  scroll.append(stage);
  stage.append(frame);
  let points = [], scale = null, rotation = 0;

  function layout() {
    if (!panel.open) {
      svg.remove();
      canvas.style.width = '';
      stage.removeAttribute('style');
      frame.style.cssText = 'position:relative;display:inline-block;max-width:100%';
      return;
    }
    frame.append(svg);
    const zoom = Number(control('zoom').value);
    const w = canvas.width*zoom, h = canvas.height*zoom;
    const [width,height] = rotation%180 ? [h,w] : [w,h];
    stage.style.cssText = 'position:relative;width:'+width+'px;height:'+height+'px';
    frame.style.cssText = 'position:absolute;width:'+w+'px;left:50%;top:50%;transform:translate(-50%,-50%) rotate('+rotation+'deg)';
    canvas.style.width = '100%';
  }

  function draw(vertices, color, closed, id) {
    if (!vertices.length) return;
    const xy = vertices.map(p => viewport.convertToViewportPoint(...p));
    const shape = document.createElementNS(svg.namespaceURI,closed?'polygon':'polyline');
    shape.setAttribute('points',xy.map(p=>p.join(',')).join(' '));
    shape.setAttribute('fill',closed ? color+'22' : 'none');
    shape.setAttribute('stroke',color);
    shape.setAttribute('stroke-width','2');
    svg.append(shape);
    for (const [x,y] of xy) {
      const dot = document.createElementNS(svg.namespaceURI,'circle');
      dot.setAttribute('cx',x);
      dot.setAttribute('cy',y);
      dot.setAttribute('r','4');
      dot.setAttribute('fill',color);
      svg.append(dot);
    }
    if (id) {
      const tag = document.createElementNS(svg.namespaceURI,'text');
      tag.setAttribute('x',xy[0][0]+4);
      tag.setAttribute('y',xy[0][1]-6);
      tag.setAttribute('fill',color);
      tag.textContent = id;
      svg.append(tag);
    }
  }

  function calculate() {
    if (!scale) return {message:'Немає масштабу. Позначте дві точки відомого відрізка, введіть довжину в метрах і підтвердьте.'};
    const mode = control('mode').value;
    const line = mode==='line';
    if (points.length < (line?2:3)) return {message:line?'Позначте дві кінцеві точки.':'Позначте вершини по порядку. Контур замикається автоматично.'};
    const depth = control('depth').valueAsNumber;
    const size = line ? distance(...points)*scale.ratio : area(points)*scale.ratio**2;
    if (!size) return {message:'Перевірте точки, контур не повинен перетинати себе.'};
    if (mode==='volume' && (!(depth>0) || !control('depthOK').checked))
      return {message:'Площа '+rounded(size)+' м². Введіть і підтвердьте глибину або товщину.'};
    const quantity = rounded(mode==='volume'?size*depth:size);
    if (!(quantity>0 && quantity<=1e12)) return {message:'Перевірте розміри й масштаб.'};
    const unit = line?'м.п.':mode==='area'?'м²':'м³';
    return {quantity,unit,message:quantity+' '+unit};
  }

  function update() {
    const current = calculate();
    const known = control('length').valueAsNumber;
    control('scale').disabled = !!scale || !(known>0 && points.length===2 && distance(...points)>0);
    control('length').disabled = !!scale;
    control('mode').disabled = !scale;
    panel.querySelector('[data-depth]').hidden = control('mode').value!=='volume';
    panel.querySelector('[role=status]').textContent = current.message;
    control('verified').disabled = !current.quantity || !control('label').value.trim();
    control('add').disabled = control('verified').disabled || !control('verified').checked;
    svg.replaceChildren();
    for (const mark of marks()) draw(mark.points,'#087554',mark.unit!=='м.п.',mark.id);
    if (scale) draw(scale.points,'#1458cc',false);
    draw(points,'#ce3923',!!scale && control('mode').value!=='line' && points.length>=3);
  }
  function revise() {
    control('verified').checked = false;
    update();
  }
  function resetPoints() {
    points = [];
    control('depthOK').checked = false;
    control('depth').value = '';
    revise();
  }
  panel.ontoggle = layout;
  control('rotate').onclick = () => { rotation = (rotation+90)%360; layout(); };
  control('zoom').onchange = layout;
  control('length').oninput = control('label').oninput = revise;
  control('mode').onchange = resetPoints;
  control('depth').oninput = () => { control('depthOK').checked = false; revise(); };
  control('depthOK').onchange = revise;
  control('verified').onchange = update;
  control('undo').onclick = () => { points.pop(); revise(); };
  control('reset').onclick = () => { scale = null; control('length').value = ''; resetPoints(); };
  control('scale').onclick = () => {
    const metres = control('length').valueAsNumber;
    scale = {points,metres,ratio:metres/distance(...points)};
    resetPoints();
  };
  svg.onclick = event => {
    if (points.length >= (!scale || control('mode').value==='line'?2:32)) return;
    const pt = new DOMPoint(event.clientX,event.clientY).matrixTransform(svg.getScreenCTM().inverse());
    points.push(viewport.convertToPdfPoint(pt.x,pt.y));
    revise();
  };
  control('add').onclick = () => {
    const {quantity,unit} = calculate();
    const label = control('label').value.trim();
    if (!quantity || !label || !control('verified').checked || !frame.isConnected) return;
    const id = nextId();
    const closed = control('mode').value!=='line';
    const lengths = points.slice(1).map((p,i)=>rounded(distance(points[i],p)*scale.ratio));
    if (closed) lengths.push(rounded(distance(points.at(-1),points[0])*scale.ratio));
    const source = [file.name.slice(0,180),id,'Координати PDF: '+coordinates(points),
      'Масштаб: '+coordinates(scale.points)+' = '+scale.metres+' м',
      'Сторони (м): '+lengths.join(', '),
      ...(unit==='м³'?['Глибина: '+control('depth').valueAsNumber+' м']:[]),
      quantity+' '+unit].join(' · ');
    if (source.length>2000) {
      panel.querySelector('[role=status]').textContent = 'Забагато координат. Спростіть контур.';
      return;
    }
    const mark = {points,closed,id,scale:{points:scale.points,metres:scale.metres},
      depthMetres:unit==='м³'?control('depth').valueAsNumber:null};
    append({label,unit,quantity,page,source,basis:{label,unit,quantity,description:source}}, mark);
    panel.querySelector('[data-added]').textContent = 'У чернетці: '+id+' · '+label+' · '+quantity+' '+unit;
    control('label').value = '';
    resetPoints();
  };
  update();
  return update;
}
