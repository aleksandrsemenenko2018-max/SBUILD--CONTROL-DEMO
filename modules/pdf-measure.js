import {distance, footprint, checkCalibration} from './plan-geometry.js';

// All measurements use PDF user coordinates. Display pixels never define a metre.
const rounded = value => Math.round(value * 1e6) / 1e6;
const coordinates = points => points.map(p => p.map(rounded).join(',')).join(' → ');
const shapeErrors = {
  shape:'Перевірте вершини. Контур має бути простим, без самоперетину.',
  overlap:'Ділянки накладаються або повторюються. Виправте останній контур.',
  outside:'Отвір має бути повністю всередині однієї ділянки, без дотику до краю.',
  holes:'Отвори не можуть повторюватися, перекриватися або містити один одного.',
  limit:'До 16 контурів на один вимір.',
};
const calibrationErrors = {
  length:'Позначте два кінці другого відрізка та введіть відому довжину в метрах.',
  angle:'Потрібен другий напрямок під кутом від 60° до 120° до першого.',
  scale:'Розбіжність масштабів перевищує 1 %. Перевірте скан і відрізки.',
};

export function mountPdfMeasure({file, page, viewport, frame, append, marks, nextId, isScan=false}) {
  const canvas = frame.querySelector('canvas');
  const panel = document.createElement('details');
  panel.id = 'pdfMeasure';
  panel.innerHTML = `
    <summary>Виміряти на кресленні</summary>
    <p>Лише для плоского креслення з єдиним масштабом. Для фото з перспективою потрібен випрямлений план з відомим розміром.</p>
    <label>Джерело сторінки ${page}<select name="sourceType">
      <option value="plan">Плоский план з єдиним масштабом</option>
      <option value="scan">Випрямлений скан</option>
      <option value="unknown">Перспективне фото або невідомий масштаб</option>
    </select></label>
    <div data-scan hidden>
      <p>Виміряйте два відомі відрізки у різних напрямках. Кут між ними від 60° до 120°, розбіжність масштабу до 1 %.</p>
      <label><input type="checkbox" name="flat"> Скан випрямлено, перспектива відсутня</label>
    </div>
    <p data-calibration></p>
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
    <div data-rings hidden>
      <button type="button" name="hole">Завершити контур і додати отвір</button>
      <button type="button" name="area">Завершити контур і додати ділянку</button>
      <p data-parts></p>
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
  const sourceType = control('sourceType');
  if (isScan) {
    sourceType.value = 'scan';
    sourceType.querySelector('[value=plan]').disabled = true;
  }
  const isFlat = () => sourceType.value==='scan' ? control('flat').checked : sourceType.value==='plan' && !isScan;
  let points = [], scale = null, primary = null, rotation = 0;
  let completed = [], ringType = 'area';
  const outline = () => [...completed,{type:ringType,points}];
  const knownLength = () => control('length').valueAsNumber;
  function calibrationIssue() {
    if (!isFlat() || !(knownLength()>0) || points.length!==2 || !distance(...points)) return 'length';
    return primary && checkCalibration(primary,{points,metres:knownLength()});
  }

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
    if (!isFlat()) return {message:sourceType.value==='scan'
      ? 'Підтвердьте, що скан випрямлено та обидва розміри відомі.'
      : 'Неможливо виміряти. Потрібен плоский план без перспективи та відомий розмір.'};
    if (!scale) {
      if (primary) return {message:calibrationErrors[calibrationIssue()] || 'Підтвердьте контрольний відрізок.'};
      return {message:'Немає масштабу. Позначте дві точки відомого відрізка, введіть довжину в метрах і підтвердьте.'};
    }
    const mode = control('mode').value;
    const line = mode==='line';
    if (points.length < (line?2:3)) return {message:line?'Позначте дві кінцеві точки.':'Позначте вершини по порядку. Контур замикається автоматично.'};
    const depth = control('depth').valueAsNumber;
    const [outer,...rings] = outline();
    const net = line ? null : footprint(outer.points,rings);
    if (net?.error) return {message:shapeErrors[net.error]};
    const size = line ? distance(...points)*scale.ratio : net.area*scale.ratio**2;
    if (!(size>0 && Number.isFinite(size))) return {message:'Перевірте розміри й масштаб.'};
    if (mode==='volume' && (!(depth>0) || !control('depthOK').checked))
      return {canExtend:true,message:'Площа '+rounded(size)+' м². Введіть і підтвердьте глибину або товщину.'};
    const quantity = rounded(mode==='volume'?size*depth:size);
    if (!(quantity>0 && quantity<=1e12)) return {message:'Перевірте розміри й масштаб.'};
    const unit = line?'м.п.':mode==='area'?'м²':'м³';
    return {quantity,unit,canExtend:!line,message:quantity+' '+unit};
  }

  function update() {
    const current = calculate();
    const scan = sourceType.value==='scan';
    panel.querySelector('[data-scan]').hidden = !scan;
    panel.querySelector('[data-calibration]').textContent = scale
      ? 'С. '+page+' · Еталон '+scale.metres+' м'+(scale.scanCheck?' · Контроль '+scale.scanCheck.metres+' м':'')
      : primary?'Перший еталон '+primary.metres+' м. Позначте другий відрізок.':'';
    control('scale').textContent = scan && !primary && !scale?'Задати перший відрізок':'Підтвердити масштаб';
    control('scale').disabled = !!scale || !!calibrationIssue();
    control('length').disabled = !!scale || !isFlat();
    panel.querySelector('[data-rings]').hidden = !scale || control('mode').value==='line';
    panel.querySelector('[data-parts]').textContent = 'Контур '+(completed.length+1)+' із 16 · '+
      (ringType==='hole'?'отвір':'ділянка')+' · вершин '+points.length+' із 32';
    control('area').disabled = control('hole').disabled = !current.canExtend || completed.length>=15;
    control('mode').disabled = !scale;
    panel.querySelector('[data-depth]').hidden = control('mode').value!=='volume';
    panel.querySelector('[role=status]').textContent = current.message;
    control('verified').disabled = !current.quantity || !control('label').value.trim();
    control('add').disabled = control('verified').disabled || !control('verified').checked;
    svg.replaceChildren();
    for (const mark of marks()) {
      draw(mark.points,'#087554',mark.unit!=='м.п.',mark.id);
      for (const ring of mark.rings??[]) draw(ring.points,ring.type==='hole'?'#b83606':'#087554',true);
    }
    if (primary) draw(primary.points,'#1458cc',false);
    if (scale) draw(scale.points,'#1458cc',false);
    if (scale?.scanCheck) draw(scale.scanCheck.points,'#235cc6',false);
    for (const ring of completed) draw(ring.points,ring.type==='hole'?'#b83606':'#087554',true);
    draw(points,'#ce3923',!!scale && control('mode').value!=='line' && points.length>=3);
  }
  function revise() {
    control('verified').checked = false;
    update();
  }
  function resetPoints() {
    points = [];
    completed = [];
    ringType = 'area';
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
  for (const type of ['hole','area']) {
    control(type).onclick = () => {
      if (!calculate().canExtend || completed.length>=15) return;
      completed.push({type:ringType,points});
      points = [];
      ringType = type;
      revise();
    };
  }
  control('undo').onclick = () => {
    if (!points.length && completed.length) {
      const last = completed.pop();
      points = last.points;
      ringType = last.type;
    } else points.pop();
    revise();
  };
  function resetScale() {
    primary = scale = null;
    control('length').value = '';
    resetPoints();
  }
  sourceType.onchange = () => {
    control('flat').checked = false;
    resetScale();
  };
  control('flat').onchange = resetScale;
  control('reset').onclick = resetScale;
  control('scale').onclick = () => {
    if (calibrationIssue() || scale) return;
    const reference = {points,metres:knownLength()};
    if (sourceType.value==='scan' && !primary) {
      primary = reference;
      control('length').value = '';
    } else {
      const first = primary??reference;
      scale = {...first,ratio:first.metres/distance(...first.points),...(primary && {scanCheck:reference})};
      primary = null;
    }
    resetPoints();
  };
  svg.onclick = event => {
    if (!isFlat() || points.length >= (!scale || control('mode').value==='line'?2:32)) return;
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
    const [outer,...rings] = outline();
    const boundary = outer.points;
    const lengths = boundary.slice(1).map((p,i)=>rounded(distance(boundary[i],p)*scale.ratio));
    if (closed) lengths.push(rounded(distance(boundary.at(-1),boundary[0])*scale.ratio));
    const source = [file.name?.slice(0,180)||'PDF',id,'Координати PDF: '+coordinates(boundary),
      'Масштаб: '+coordinates(scale.points)+' = '+scale.metres+' м',
      ...(scale.scanCheck?['Контроль: '+coordinates(scale.scanCheck.points)+' = '+scale.scanCheck.metres+' м']:[]),
      'Сторони (м): '+lengths.join(', '),
      ...rings.map(ring=>(ring.type==='hole'?'Отвір −':'Ділянка +')+
        rounded(footprint(ring.points).area*scale.ratio**2)+' м²'),
      ...(unit==='м³'?['Глибина: '+control('depth').valueAsNumber+' м']:[]),
      quantity+' '+unit].join(' · ');
    if (source.length>2000) {
      panel.querySelector('[role=status]').textContent = 'Забагато координат. Спростіть контур.';
      return;
    }
    const mark = {points:boundary,closed,id,...(rings.length && {rings}),
      scale:{points:scale.points,metres:scale.metres,...(scale.scanCheck && {scanCheck:scale.scanCheck})},
      depthMetres:unit==='м³'?control('depth').valueAsNumber:null};
    append({label,unit,quantity,page,source,basis:{label,unit,quantity,description:source}}, mark);
    panel.querySelector('[data-added]').textContent = 'У чернетці: '+id+' · '+label+' · '+quantity+' '+unit;
    control('label').value = '';
    resetPoints();
  };
  update();
  return update;
}
