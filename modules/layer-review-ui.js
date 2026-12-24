import {reviews,reviewLayer} from './layer-review.js';

export function mountLayerReview(root) {
  const doc=root.ownerDocument;
  const language=()=>({uk:0,ru:1,en:2})[doc.documentElement.lang]??0;
  const tr=s=>s.split('|')[language()];
  const bindings=new Map();
  function add(parent,tag,text){
    const el=doc.createElement(tag);
    if(text){ bindings.set(el,text);el.textContent=tr(text); }
    parent.append(el);
    return el;
  }
  const panel=add(root,'details');
  panel.dataset.layerReview='';
  add(panel,'summary','Перевірка переходу між етапами|Проверка перехода между этапами|Check a work transition');
  add(panel,'p','Звірте систему, документ і всі кроки по порядку. Перевірка не замінює проєкт та огляд.|Сверьте систему, документ и все шаги по порядку. Проверка не заменяет проект и осмотр.|Check the system, document and steps in order. Design and inspection are still required.');
  const label=add(panel,'label');
  add(label,'span','Система|Система|System');
  const select=add(label,'select');
  add(select,'option','Оберіть точний варіант|Выберите точный вариант|Choose the exact variant').value='';
  for(const r of reviews)add(select,'option',r.title.split('|').map(s=>r.product+' · '+s).join('|')).value=r.id;
  const fields=add(panel,'div');
  const output=add(panel,'p');
  output.setAttribute('role','status');
  let update=()=>{};
  function choice(label){
    const input=add(label,'select');
    for(const [v,t] of [['','Невідомо|Неизвестно|Unknown'],['yes','Так|Да|Yes'],['no','Ні|Нет|No']])
      add(input,'option',t).value=v;
    return ()=>input.value===''?null:input.value==='yes';
  }
  function show(){
    for(const node of bindings.keys())if(fields.contains(node))bindings.delete(node);
    fields.replaceChildren();
    output.textContent='';
    update=()=>{};
    const r=reviews.find(item=>item.id===select.value);
    if(!r)return;
    if(!r.source){
      add(fields,'p','Перехід заблоковано: редакція або джерело не підтверджені.|Переход заблокирован: редакция или источник не подтверждены.|Transition blocked: document edition or source is not verified.');
      return;
    }
    const link=add(fields,'a','Документ виробника|Документ производителя|Manufacturer document');
    link.href=r.source;link.target='_blank';link.rel='noopener noreferrer';
    const code=add(fields,'p');
    code.style.overflowWrap='anywhere';
    code.textContent=r.revision+' · PDF '+r.page+' · SHA-256 '+r.sha256;
    const confirm=add(fields,'label');
    add(confirm,'span','Точна система та редакція збігаються|Точная система и редакция совпадают|Exact system and document revision match');
    const exact=choice(confirm);
    const list=add(fields,'ol');
    const read=r.checks.map(check=>{
      const field=add(add(list,'li'),'label');
      if(typeof check==='string'){add(field,'span',check);return choice(field);}
      const [text,min,max,strict]=check;
      const range=(strict?'> ':'≥ ')+min+(max==null?'':' … ≤ '+max);
      add(field,'span',text.split('|').map(t=>t+' ('+range+')').join('|'));
      const input=add(field,'input');
      input.type='number';input.step='any';input.inputMode='decimal';
      return ()=>input.valueAsNumber;
    });
    update=()=>{
      const result=reviewLayer(r.id,exact()===true?r.sha256:null,read.map(fn=>fn()));
      const step=result.index==null?'':tr('Крок|Шаг|Step')+' '+(result.index+1)+'. ';
      if(result.status==='review')output.textContent=tr('Перевірені умови виконано. Передайте на огляд.|Проверенные условия выполнены. Передайте на осмотр.|Checked conditions met. Submit for inspection.');
      else if(result.status==='stop')output.textContent=step+tr(result.action)+' '+tr('Повторно перевірте після погодженого виправлення.|Проверьте повторно после согласованного исправления.|Recheck after approved correction.');
      else output.textContent=step+tr('Перехід заблоковано. Бракує підтверджених даних.|Переход заблокирован. Не хватает подтверждённых данных.|Transition blocked. Evidence missing.');
    };
    update();
  }
  select.addEventListener('change',show);
  fields.addEventListener('input',()=>update());
  fields.addEventListener('change',()=>update());
  new MutationObserver(()=>{
    for(const [node,s] of bindings)node.textContent=tr(s);
    update();
  }).observe(doc.documentElement,{attributes:true,attributeFilter:['lang']});
}
