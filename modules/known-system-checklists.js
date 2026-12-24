import { localizedUi } from './app-language.js';

const mpi25='https://baumit.ua/files/ua/pdf_files/pds_mpi_25_bua_uk_14549.pdf';
const systemOptions=Object.freeze([
 Object.freeze({value:'mpi25-dense-concrete',specialty:'plaster',title:'Baumit MPI 25, щільний бетон стін усередині',
  source:mpi25,checks:Object.freeze([
   'MPI 25: підтвердити стандартну суміш, не MPI 25 L, і міцний очищений бетон',
   'MPI 25: перевірити адгезійну підготовку щільного бетону за технічним листом; при застосуванні Baumit Spritz витримати щонайменше 24 год',
   'MPI 25: перед нанесенням звірити умови в приміщенні і шар стіни від 10 до 25 мм за одне нанесення',
   'MPI 25: зафіксувати підготовку й параметри для приймання, не переносити їх на стелі або іншу основу',
  ])}),
 Object.freeze({value:'mpi25-ceramic-brick',specialty:'plaster',title:'Baumit MPI 25, керамічна цегла стін усередині',
  source:mpi25,checks:Object.freeze([
   'MPI 25: підтвердити стандартну суміш, не MPI 25 L, і очищену керамічну цеглу',
   'MPI 25: для цієї цегли не застосовувати ґрунтування з варіанта для бетону; зволожити основу за 15 хв до нанесення',
   'MPI 25: перед нанесенням звірити умови в приміщенні і шар стіни від 10 до 25 мм за одне нанесення',
   'MPI 25: зафіксувати підготовку й параметри для приймання, не переносити їх на газобетон',
  ])}),
 Object.freeze({value:'cm9-interior-concrete-wall',specialty:'tiling',
  title:'Ceresit CM 9, кераміка на недеформівній бетонній стіні всередині',
  source:'https://datasheets.tdx.henkel.com/CERESIT-CM-9-uk_UA.pdf',
  checks:Object.freeze([
   'CM 9: звірити марку клею, внутрішню недеформівну бетонну стіну й кераміку до 40 × 40 см з водопоглинанням від 3%; за інших умов не застосовувати цей сценарій',
   'CM 9: оглянути суху, міцну, рівну й очищену основу; звірити температуру основи +5…+30 °C і необхідність окремої підготовки за технічним листом',
   'CM 9: після першого замішування дати суміші близько 5 хв і перемішати повторно; відокремити строк використання замісу (до 2 год) від часу роботи з уже нанесеним клеєм',
   'CM 9: розподілити клей зубчастим шпателем; не змочувати плитку наперед, не перевищувати 10 мм клею та залишити шви від 2 мм',
   'CM 9: за +20 ± 2 °C і 55 ± 5% вологості покривати тільки площу, яку можна облицювати за 10 хв; у теплі робочий час коротший',
   'CM 9: за тих самих нормальних умов не заповнювати шви раніше ніж за 48 год; якщо умови інші, звірити паузу з технічним листом та погодити її до наступного етапу',
  ])}),
 Object.freeze({value:'cl51',specialty:'waterproofing',title:'Ceresit CL 51 / CL 152, внутрішня волога зона',
  source:'https://www.ceresit.ua/catalog/oblicjuvannja/polimerna-hidroizoljacija/produkti.html/ceresit-cl-51/SAP_0201SKC013R0.html',
  checks:Object.freeze([
   'CL 51: звірити основу, підготовку і внутрішню зону з технічним описом',
   'CL 51: перевірити кути, проходки і монтаж стрічки за вузлом',
   'CL 51: підтвердити твердіння першого шару перед нанесенням другого',
   'CL 51: звірити кількість шарів і товщину із системним описом',
   'CL 51: перевірити суцільність покриття і зберегти фото до облицювання',
  ])}),
 Object.freeze({value:'cr66-mineral-taped',specialty:'waterproofing',title:'Ceresit CR 66 / CL 152, проєктні примикання на мінеральній основі',
  source:'https://www.ceresit.ua/catalog/gidroizolicija/elastycna-cementna-hidroizoljacija/produkti.html/ceresit-cr-66/SAP_0201WJC014C4.html',
  checks:Object.freeze([
   'CR 66: звірити точну двокомпонентну систему, мінеральну основу, умови та проєктні примикання; не підміняти її CL 51 або CR 65',
   'CR 66: оглянути міцну, рівну, шорстку й очищену основу, звірити ремонт і зволоження перед нанесенням',
   'CR 66: звірити пропорцію компонентів з технічним листом; сухий компонент А додають до рідкого B, не до води',
   'CR 66: у потрібних вузлах закласти CL 152 у перший шар і накрити другим; наступні шари йдуть мокрим по мокрому',
   'CR 66: перевірити покриття стрічки та суцільність, зафіксувати вузли до закриття; сумнівну ділянку передати на огляд',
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
 const ui=localizedUi(doc,'knownChecklistPreview');
 const preview=doc.createElement('section');
 preview.dataset.knownChecklistPreview='';
 preview.hidden=true;
 source.insertAdjacentElement('afterend',preview);
 function showSource() {
   source.replaceChildren();
   preview.replaceChildren();
   preview.hidden=true;
   const selected=knownChecklistSystems(specialty.value).find(row=>row.value===system.value);
   if(!selected)return;
   const link=doc.createElement('a');
   ui.text(link,'source');
   link.href=selected.source;link.target='_blank';link.rel='noopener noreferrer';
   source.append(link);
   if(selected.value==='mpi25-dense-concrete'){
     const heading=doc.createElement('p');ui.text(heading,'preview');
     const list=doc.createElement('ol');
     for(let index=1;index<=4;index++){const line=doc.createElement('li');ui.text(line,'mpi25Step'+index);list.append(line);}
     preview.append(heading,list);preview.hidden=false;
   }
 }
 function refresh() {
   system.replaceChildren(ui.option('base',''),...knownChecklistSystems(specialty.value).map(row=>row.value==='mpi25-dense-concrete' ? ui.option('mpi25Title',row.value) : new Option(row.title,row.value)));
   showSource();
 }
 specialty.addEventListener('change',refresh);
 system.addEventListener('change',showSource);
 form.addEventListener('reset',()=>queueMicrotask(refresh));
 refresh();
 return refresh;
}
