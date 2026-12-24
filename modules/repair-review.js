import {reviews} from './layer-review.js';

// Separate from handoff gates. A defect can occur outside the handoff sequence.
export const repairs=[
 ['acryl-putz-st10','Бульбашки під паперовою стрічкою на стику ГКЛ|Пузырьки под бумажной лентой на стыке ГКЛ|Bubbles under paper tape at a plasterboard joint',
  'Суміш під стрічкою ще свіжа|Смесь под лентой ещё свежая|Filler under the tape is still fresh',
  'Шпателем утисніть стрічку у свіжий шар, видаліть повітря. Перевірте прилягання. Вирівнюйте ширшим шпателем після висихання шва.|Шпателем вдавите ленту в свежий слой, удалите воздух. Проверьте прилегание. Выравнивайте широким шпателем после высыхания шва.|Press tape into fresh filler with a spatula to remove air. Check contact. Use a wider blade for levelling once the joint dries.'],
 ['rotband-finish','Шорсткість фінішної поверхні|Шероховатость финишной поверхности|Rough finish',
  'Шар сухий, без відшарування|Слой сухой, без отслоения|Coat dry and intact',
  'Відшліфуйте сухий шар абразивом №150–240, бажано №220. Перевірте рівність.|Отшлифуйте сухой слой абразивом №150–240, желательно №220. Проверьте ровность.|Sand the dry coat with grit 150–240, preferably 220. Check evenness.'],
 ['ce40','Сухий наліт на плитці після затирання|Сухой налёт на плитке после затирки|Dry grout haze on tiles',
  'Наліт сухий і лише на плитці|Налёт сухой и только на плитке|Haze is dry and confined to tile faces',
  'Зніміть наліт сухою ганчіркою. Не зволожуйте шви в перші 24 години.|Удалите налёт сухой тряпкой. Не увлажняйте швы в первые 24 часа.|Remove haze with a dry cloth. Keep joints dry for the first 24 hours.'],
 ['farbex-acrylic-filler','Свіжий надлишок одразу після розпилення|Свежий излишек сразу после распыления|Fresh excess immediately after spraying',
  'Щойно нанесено розпилювачем, шар не висох|Только что нанесено распылителем, слой не высох|Fresh spray application, still wet',
  'Лише поки матеріал свіжий, зніміть надлишок і вирівняйте широким шпателем. Перевірте межу 2 мм за шар. Якщо матеріал затвердів або є відшарування, не застосовуйте цей спосіб: потрібен огляд.|Только пока материал свежий, снимите излишек и выровняйте широким шпателем. Проверьте предел 2 мм на слой. Если материал затвердел или есть отслоение, не применяйте этот способ: нужен осмотр.|Only while the material is fresh, remove excess and level with a wide blade. Check the 2 mm per-coat limit. If hardened or delaminated, do not use this method: inspection is required.'],
 ['ct48','Неміцна ділянка перед фарбуванням|Непрочный участок перед окраской|Weak patch before painting',
  'Підготовка основи до нанесення CT 48|Подготовка основания до нанесения CT 48|Substrate preparation before CT 48',
  'Видаліть неміцний матеріал. За потреби погодьте ремонт відповідним матеріалом Ceresit. Перевірте міцність перед фарбуванням.|Удалите слабый материал. При необходимости согласуйте ремонт подходящим материалом Ceresit. Проверьте прочность перед окраской.|Remove unsound material. If needed, agree a suitable Ceresit repair product. Verify strength before painting.']
];
export function repairAdvice(id,edition,confirmed){
  const rule=reviews.find(r=>r.id===id);
  if(!rule?.source || rule.sha256!==edition || confirmed!==true)return null;
  const repair=repairs.find(([key])=>key===id);
  return repair?{action:repair[3],source:rule.source}:null;
}

export function mountRepairReview(root){
  const doc=root.ownerDocument;
  const tr=s=>s.split('|')[({ru:1,en:2})[doc.documentElement.lang]??0];
  const labels=[];
  function add(parent,tag,text){
    const node=doc.createElement(tag);
    if(text)labels.push([node,text]);
    parent.append(node);return node;
  }
  const section=add(root,'details');
  section.dataset.repairReview='';
  add(section,'summary','Уточнити спосіб виправлення|Уточнить способ исправления|Check a repair method');
  const label=add(section,'label');
  add(label,'span','Матеріал і дефект|Материал и дефект|Material and defect');
  const select=add(label,'select');
  add(select,'option','Оберіть ситуацію|Выберите ситуацию|Choose a case').value='';
  for(const [id,name] of repairs){
    const r=reviews.find(item=>item.id===id);
    if(r?.source)add(select,'option',name.split('|').map(s=>r.product+' · '+s).join('|')).value=id;
  }
  const detail=add(section,'div');
  const link=add(detail,'a');
  link.target='_blank';link.rel='noopener noreferrer';link.style.overflowWrap='anywhere';
  const field=add(detail,'label');
  const input=add(field,'input');input.type='checkbox';
  const caption=add(field,'span');
  const result=add(detail,'p');result.setAttribute('aria-live','polite');
  function render(){
    for(const [el,text] of labels)el.textContent=tr(text);
    const r=reviews.find(item=>item.id===select.value);
    detail.hidden=!r?.source;
    if(detail.hidden){input.checked=false;result.textContent='';return;}
    link.href=r.source;
    link.textContent=r.revision+' · PDF '+r.page+' · SHA-256 '+r.sha256;
    caption.textContent=tr('Редакцію звірено. |Редакция проверена. |Edition verified. ')+tr(repairs.find(([id])=>id===r.id)[2]);
    const advice=repairAdvice(r.id,r.sha256,input.checked);
    result.textContent=tr(advice?.action??'Не виконуйте ремонт без перевірки умов та огляду.|Не выполняйте ремонт без проверки условий и осмотра.|Hold repair until inspection and confirmation of conditions.');
  }
  select.addEventListener('change',()=>{input.checked=false;render();});
  input.addEventListener('change',render);
  new MutationObserver(render).observe(doc.documentElement,{attributes:true,attributeFilter:['lang']});
  render();
  root.addEventListener('reset-repair-review',()=>{select.value='';section.open=false;render();});
}
