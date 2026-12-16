const systemOptions=Object.freeze([
 Object.freeze({value:'cl51',specialty:'waterproofing',title:'Ceresit CL 51 / CL 152, внутрішня волога зона',
  source:'https://www.ceresit.ua/catalog/oblicjuvannja/polimerna-hidroizoljacija/produkti.html/ceresit-cl-51/SAP_0201SKC013R0.html',
  checks:Object.freeze([
   'CL 51: звірити основу, підготовку і внутрішню зону з технічним описом',
   'CL 51: перевірити кути, проходки і монтаж стрічки за вузлом',
   'CL 51: підтвердити твердіння першого шару перед нанесенням другого',
   'CL 51: звірити кількість шарів і товщину із системним описом',
   'CL 51: перевірити суцільність покриття і зберегти фото до облицювання',
  ])}),
 Object.freeze({value:'w112',specialty:'drywall',title:'Knauf W112.ua, двошарова перегородка',
  source:'https://knauf.com/uk-UA/sistemi/sistemi-sukhogo-budivnictva/sistemi-stin/w11',
  checks:Object.freeze([
   'W112: звірити каркас, дверні отвори, примикання та вимоги вогне- й звукоізоляції',
   'W112: перевірити комунікації та зафіксувати приховані ділянки перед закриттям',
   'W112: звірити зміщення стиків і кріплення окремо для кожного шару',
   'W112: підтвердити вимоги проєкту та повторний огляд перед прийманням',
  ])}),
 Object.freeze({value:'topcem-separated',specialty:'flooring',title:'Mapei Topcem Pronto, відокремлена стяжка',
  source:'https://cdnmedia.mapei.com/docs/librariesprovider57/products-documents/1_00209_topcem-pronto_en_0c928899609e4e63973313cc67fa9476.pdf?sfvrsn=e2828a21_0',
  checks:Object.freeze([
   'Topcem Pronto: перевірити проєктний розділювальний шар, периметр і шви',
   'Topcem Pronto: підтвердити дозування води за листом та ущільнення стяжки',
   'Topcem Pronto: до покриття задокументувати вимір залишкової вологості',
  ])}),
]);

export function knownChecklistSystems(specialty) {
 return systemOptions.filter(item=>item.specialty===specialty).map(({value,title,source})=>({value,title,source}));
}

export function composeKnownChecklist(specialty,system,base) {
 const item=systemOptions.find(candidate=>candidate.value===system && candidate.specialty===specialty);
 if(system&&!item)throw Error('Система не відповідає спеціальності.');
 if(!Array.isArray(base)||!base.length||base.length>30||base.some(text=>typeof text!=='string'||!text.trim()))
  throw Error('Базовий чекліст недоступний.');
 // A confirmed system already defines the sequence; appending generic checklists can duplicate or invert its stages.
 return [...new Set(item?.checks??base)].map(text=>({text,done:false}));
}

export function mountChecklistSystemSelection(form) {
 const specialty=form.elements.specialty,system=form.elements.known_work_system, source=form.querySelector('[data-checklist-system-source]');
 const doc=form.ownerDocument;
 function showSource() {
   source.replaceChildren();
   const selected=knownChecklistSystems(specialty.value).find(row=>row.value===system.value);
   if(!selected)return;
   const link=doc.createElement('a');
   link.textContent='Настанова вибраної системи';
   link.href=selected.source;link.target='_blank';link.rel='noopener noreferrer';
   source.append(link);
 }
 function refresh() {
   system.replaceChildren(new Option('Базові перевірки',''),...knownChecklistSystems(specialty.value).map(row=>new Option(row.title,row.value)));
   showSource();
 }
 specialty.addEventListener('change',refresh);
 system.addEventListener('change',showSource);
 form.addEventListener('reset',()=>queueMicrotask(refresh));
 refresh();
 return refresh;
}
