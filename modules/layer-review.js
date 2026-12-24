// A gate checks a single documented handoff. No inference from titles or free text.
import {materialReference,getMaterialSheetGuide} from './material-reference.js';

const dry='Попередній шар висох|Предыдущий слой высох|Previous coat is dry';
const clean='Основа міцна, суха й очищена|Основание прочное, сухое и чистое|Substrate is sound, dry and clean';
const time='Минуло годин|Прошло часов|Elapsed hours';
const thickness='Товщина шару, мм|Толщина слоя, мм|Coat thickness, mm';
const normal='Умови +20 ±2 °C, RH 55 ±5%|Условия +20 ±2 °C, RH 55 ±5%|Conditions +20 ±2 °C, RH 55 ±5%';
const protect='Передбачено захист від дощу на 12 год|Предусмотрена защита от дождя на 12 ч|Rain protection arranged for 12 hours';
const coat='Зупиніть нанесення. Перевірте висихання й адгезію на проблемній ділянці.|Остановите нанесение. Проверьте высыхание и адгезию проблемного участка.|Stop coating. Inspect drying and adhesion in the affected area.';
const joint='Не закривайте стики. Звірте розкладку з проєктом і погодьте виправлення кріплень.|Не закрывайте стыки. Сверьте раскладку с проектом и согласуйте исправление креплений.|Keep joints exposed. Check the layout against the design and obtain a fixing correction plan.';
const filler='Не перекривайте дефект. Заміряйте товщину й перевірте стан шару перед виправленням.|Не перекрывайте дефект. Измерьте толщину и проверьте состояние слоя перед исправлением.|Do not cover the defect. Measure thickness and inspect the coat before repair.';
const offset=['Зміщення торцевих стиків, мм|Смещение торцевых стыков, мм|End joint offset, mm',400];
const facade='Полімерцементна фасадна декоративна штукатурка → фарба|Полимерцементная фасадная декоративная штукатурка → краска|Polymer cement decorative facade plaster → paint';
const elapsed=min=>[time,min];
const amount=max=>[thickness,0,max,true];
const roof='Не закривайте конструкцію. Перевірте розміщення мембрани та погодьте відновлення вузла за проєктом.|Не закрывайте конструкцию. Проверьте положение мембраны и согласуйте восстановление узла по проекту.|Leave the assembly exposed. Check membrane placement and agree a repair against the design.';
const rules=[
 ['baumit-mpi25',3,'Щільна бетонна стеля → Baumit Spritz → MPI 25|Плотный бетонный потолок → Baumit Spritz → MPI 25|Dense concrete ceiling → Baumit Spritz → MPI 25',
  [clean,'Spritz нанесено механізовано|Spritz нанесён механизированно|Spritz applied by machine',elapsed(24),[thickness,8,25],'Стелю не армують|Потолок не армируют|No ceiling reinforcement'],filler],
 ['ct325',1,'Сусідні полотна сітки на плитах утеплення|Смежные полотна сетки на плитах утепления|Adjacent mesh strips over insulation boards',
  [['Перекриття полотен, см|Нахлёст полотен, см|Overlap, cm',10],'Краї сітки не збігаються зі стиками плит|Края сетки не совпадают со стыками плит|Mesh edges clear of board joints','Сітка повністю вкрита розчином|Сетка полностью укрыта раствором|Mesh completely covered in mortar'],
  'Не наносіть фініш. Позначте відкриту сітку й недостатні перекриття, погодьте відновлення армування.|Не наносите финиш. Отметьте открытую сетку и недостаточные нахлёсты, согласуйте восстановление армирования.|Hold the finish. Mark exposed mesh and short laps and agree how to restore reinforcement.'],
 ['caparol-latex-satin-20',3,'Повторне фарбування за +20 °C та RH 65%|Повторная окраска при +20 °C и RH 65%|Recoating at +20 °C and 65% RH',
  ['Підтверджено +20 °C та RH 65%|Подтверждено +20 °C и RH 65%|Confirmed +20 °C and 65% RH','Основа, фарба й повітря вище +5 °C|Основание, краска и воздух выше +5 °C|Substrate, paint and air above +5 °C',elapsed(4),dry],coat],
 ['jutafol-d140',2,'D 140 SP під штучною покрівлею|D 140 SP под штучной кровлей|D 140 SP under discontinuous roofing',
  ['Звірено інструкцію рулону|Проверена инструкция рулона|Roll instructions checked','Без прямого укладання на настил|Без прямой укладки на настил|Not laid directly on decking','Плівка не торкається теплоізоляції|Плёнка не касается теплоизоляции|No contact with insulation'],roof],
 ['jutadach-135',1,'Додаткова гідроізоляція скатного даху|Дополнительная гидроизоляция скатной крыши|Secondary waterproofing on a pitched roof',
  ['Штучне покриття|Штучное покрытие|Discontinuous roof covering','Вузол підтверджено проєктом|Узел подтверждён проектом|Detail verified against design',['Температура експлуатації, °C|Температура эксплуатации, °C|Service temperature, °C',-40,80]],roof],
 ['homeseal-lds-100',2,'Пароізоляція скатного даху|Пароизоляция скатной крыши|Vapour control on a pitched roof',
  ['Пароізоляція з внутрішнього боку|Пароизоляция с внутренней стороны|Vapour control on the inside','Вузли звірено з інструкцією пакування|Узлы сверены с инструкцией на упаковке|Details checked against packaging instructions'],roof],

 ['ct48',1,facade,[clean,normal,elapsed(72),protect],coat],
 ['ct54',2,facade,[clean,normal,elapsed(24),protect],coat],
 ['ct19',1,'Контактна ґрунтівка → штукатурка|Контактная грунтовка → штукатурка|Contact primer → plaster',
  [clean,normal,elapsed(4),dry],coat],
 ['ct16',1,'Ґрунтуюча фарба → декоративна штукатурка|Грунтующая краска → декоративная штукатурка|Primer paint → decorative plaster',
  [clean,'CT 16 нанесено рівномірно|CT 16 нанесена равномерно|CT 16 applied evenly',dry],coat],
 ['ct17',1,'Повторне ґрунтування після підтвердженого висихання (не мокре по мокрому)|Повторное грунтование после подтверждённого высыхания (не мокрым по мокрому)|Repeat priming after confirmed drying (not wet-on-wet)',
  [dry,'Після огляду підтверджено потребу в наступному шарі|После осмотра подтверждена необходимость следующего слоя|Inspection confirmed another coat is necessary'],coat],
 ['rotband',2,'Бетонне перекриття → один шар|Бетонное перекрытие → один слой|Concrete soffit → single plaster coat',
  [clean,'Лише один шар|Только один слой|One coat only',amount(15)],filler],
 ['rotband-finish',2,'Наступний шар шпаклівки|Следующий слой шпаклёвки|Next filler coat',
  [dry,clean,amount(3)],filler],
 ['acryl-putz-st10',1,'Звичайне суцільне шпаклювання без локальних виїмок|Сплошное шпаклевание без локальных выемок|Standard full-surface filling without isolated cavities',
  [clean,[thickness,1,3]],filler],
 ['farbex-acrylic-filler',2,'Фінішна шпаклівка всередині → акрилове водно-дисперсійне покриття|Финишная шпаклёвка внутри → акриловое водно-дисперсионное покрытие|Interior finish filler → acrylic waterborne coating',
  [['Найбільша товщина окремого шару, мм|Наибольшая толщина отдельного слоя, мм|Maximum thickness of any individual coat, mm',0,2,true],'Кожний попередній шар висох перед наступним|Каждый предыдущий слой высох перед следующим|Each previous coat dried before the next','Останній шар повністю висох|Последний слой полностью высох|Final coat fully dry',['Годин після нанесення останнього шару|Часов после нанесения последнего слоя|Hours since application of the final coat',24],'Поверхню зашліфовано та заґрунтовано|Поверхность отшлифована и загрунтована|Surface sanded and primed','Сумісність перевірено на малій ділянці|Совместимость проверена на малом участке|Compatibility tested on a small patch',['Температура повітря під час шпаклювання, °C|Температура воздуха при шпаклевании, °C|Air temperature during filling, °C',10,35],['Температура робочої поверхні під час шпаклювання, °C|Температура рабочей поверхности при шпаклевании, °C|Working surface temperature during filling, °C',10,35],['Відносна вологість повітря під час шпаклювання, %|Относительная влажность воздуха при шпаклевании, %|Relative air humidity during filling, %',0,80]],coat],
 ['uniflott',2,'Заповнені шви → шліфування|Заполненные швы → шлифование|Filled joints → sanding',
  ['Шви заповнені|Швы заполнены|Joints filled','Шви повністю висохли|Швы полностью высохли|Joints fully dry'],
  'Припиніть шліфування. Дочекайтеся повного висихання, перевірте цілісність шва.|Остановите шлифование. Дождитесь полного высыхания, проверьте целостность шва.|Stop sanding. Wait for full drying and inspect joint integrity.'],
 ['knauf-w111',60,'Вертикальні плити коротші за висоту приміщення|Вертикальные плиты короче высоты помещения|Vertical boards shorter than room height',
  ['Ширина 1250 мм, крок стійок 625 мм|Ширина 1250 мм, шаг стоек 625 мм|1250 mm boards on 625 mm stud centres',offset],joint],
 ['knauf-d112',68,'Поперечна обшивка стелі|Поперечная обшивка потолка|Transverse ceiling boarding',
  ['Плити 1200/1250 мм перпендикулярно несучим профілям|Плиты 1200/1250 мм перпендикулярно несущим профилям|1200/1250 mm boards perpendicular to supporting profiles','Торцеві крайки на несучих профілях|Торцевые кромки на несущих профилях|Board ends on supporting profiles',offset],joint],
 ['ce40',1,'Затирка → очищення плитки протягом перших п’яти діб|Затирка → очистка плитки в первые пять суток|Grout → tile cleaning within the first five days',
  [normal,[time,24,120],'Шви не зволожували перші 24 год|Швы не увлажняли первые 24 ч|Joints kept dry for 24 hours','Лише чиста вода без мийних засобів|Только чистая вода без моющих средств|Clean water only, no detergent'],
  'Зупиніть миття. Огляньте шви на вимивання та зміну кольору.|Прекратите мытьё. Осмотрите швы на вымывание и изменение цвета.|Stop washing. Inspect joints for washout and discolouration.'],
 ['unifit-035',2,'Скатний дах → ненавантажена теплоізоляція|Скатная крыша → ненагруженная теплоизоляция|Pitched roof → unloaded insulation',
  ['Вузол відповідає проєкту|Узел соответствует проекту|Detail matches design','Немає прямого навантаження на вату|Нет прямой нагрузки на вату|No direct load on insulation'],
  'Не закривайте вату. Перевірте зминання та передачу навантаження з проєктувальником.|Не закрывайте вату. Проверьте смятие и передачу нагрузки с проектировщиком.|Keep insulation visible. Review compression and load paths with the designer.']
];
// Exact captured review pins for eleven recovered records plus six independently
// re-reviewed current official UA byte digests. Held rules have no pin.
const reviewedPins = {
  "baumit-mpi25": {
    "sha256": "a4409bc2ec8b0aae8ae41b676ff200c113de24f5b8b5208128d7c629d1f1d9fb",
    "edition": "MPI 25",
    "url": "https://baumit.ua/files/ua/pdf_files/pds_mpi_25_bua_uk_14549.pdf"
  },
  "ct325": {
    "sha256": "e21460fb3fc5a69d787e3609162237098467068d85f5f0683900f7d96657dff8",
    "edition": "CT 325",
    "url": "https://datasheets.tdx.henkel.com/CERESIT-CT-325-uk_UA.pdf"
  },
  "caparol-latex-satin-20": {
    "sha256": "5341c8ff7456809f5e187a875541fc41a50f2d484225f44ae603478046ca284b",
    "edition": "TI 324, вересень 2021",
    "url": "https://www.caparol.ua/caparol_pim_import/caparol_ua/products/ti/260564/TI_LatexSatin_20_UA.pdf"
  },
  "jutafol-d140": {
    "sha256": "f20a53052419ea769bda7bf4bf0cfaedd7f6242dd94386396f3d07ac0884eab7",
    "edition": "21.03.2019 CZ",
    "url": "https://eshop.juta.cz/media/nezarazene/tl-jutafol-d-140-sp-cz.pdf"
  },
  "jutadach-135": {
    "sha256": "0d9193f7b901a6f0f83bada5fac2059cc25a0a6ac54668034554d578652f3793",
    "edition": "01.03.2026 CZ",
    "url": "https://eshop.juta.cz/media/nezarazene/tl-jutadach-135-cz.pdf"
  },
  "homeseal-lds-100": {
    "sha256": "d063957100a040a89af028b21f91555f8cfa0cf752dd81781e98d81d2f03b789",
    "edition": "LDS 100 EN",
    "url": "https://pim.knaufinsulation.com/files/download/productblad_knauf_insulation_homeseal_lds_100__504865.pdf"
  },
  "ct48": {
    "sha256": "0385aad8b98d5ea5a6a6c1fa65505e06cace1390ac9a5057f038394e28e33225",
    "edition": "CT 48",
    "url": "https://datasheets.tdx.henkel.com/CERESIT-CT-48-uk_UA.pdf"
  },
  "acryl-putz-st10": {
    "sha256": "1d155a5b0ff61bf37176df1ab25bb2db5a93333e6116602493e3965759a69238",
    "edition": "ST10",
    "url": "https://www.sniezka.ua/file/products/__ST10_1.pdf"
  },
  "knauf-w111": {
    "sha256": "321f05282ccb95201fba74eda083042db00f9b634fc8f05eb5aa124dfcf20a53",
    "edition": "W11.ua",
    "url": "https://knauf.com/api/download-center/v1/assets/73f7fba6-c571-4535-9ef7-c4c0d5e87b65?country=ua&download=true&locale=uk-UA"
  },
  "knauf-d112": {
    "sha256": "53c0e3254228050fc3579fea778099e1c839abcf6dc90ec4d4fbb84372cb3d78",
    "edition": "D11.ua 06/2019",
    "url": "https://knauf.com/api/download-center/v1/assets/e8fc91a3-446b-4403-86b9-c7d2646ee902?country=ua&download=true&locale=uk-UA"
  },
  "unifit-035": {
    "sha256": "b14e7704e6172d40e61109a6489530918b876a9d404a8a8a8bf1b209e955c6ff",
    "edition": "2026",
    "url": "https://knauf.com/api/download-center/v1/assets/1a0ea001-5be4-4078-bea4-81d256102164?country=ua&download=true"
  },
  "ct54": {
    "sha256": "4235447091480b36486ff9932bb0a5131626b9623b20144d7cb56f1521a8bc3a",
    "edition": "CT 54",
    "url": "https://datasheets.tdx.henkel.com/CERESIT-CT-54-uk_UA.pdf"
  },
  "ct19": {
    "sha256": "5d6bfd30c5ad0c144eff40ebcad241c63f61041e0717781e3d25b3753d25bc58",
    "edition": "CT 19",
    "url": "https://datasheets.tdx.henkel.com/CERESIT-CT-19-uk_UA.pdf"
  },
  "ct16": {
    "sha256": "007aea4ed50c4e210d303f7d84accf11e1e3f6a06412ad22df830460773c42fe",
    "edition": "CT 16",
    "url": "https://datasheets.tdx.henkel.com/CERESIT-CT-16-uk_UA.pdf"
  },
  "ct17": {
    "sha256": "5dfd3ed56e9cd5e84012e0e789830aa79600c50f2482c7ed859a7f2e3426b2e7",
    "edition": "CT 17",
    "url": "https://datasheets.tdx.henkel.com/CERESIT-CT-17-uk_UA.pdf"
  },
  "farbex-acrylic-filler": {
    "sha256": "8daea7dcb2fefac7f36ae3d4ff96d700b47070e107d570320c622e469686b44d",
    "edition": "16.02.2024",
    "url": "https://my.farbex.ua/ru/portal/pdfgen/31?download=true&lang=ua"
  },
  "ce40": {
    "sha256": "e0c4c72810377e2ce2f05c5678d0745ea2184c21e56553a5d47dd675c470e87e",
    "edition": "CE 40",
    "url": "https://datasheets.tdx.henkel.com/CERESIT-CE-40-uk_UA.pdf"
  }
};

export function isReviewedLayerSource(id,sheet) {
  if (!Object.hasOwn(reviewedPins,id)) return false;
  const pin=reviewedPins[id];
  if (sheet?.sha256 !== pin.sha256 || sheet?.edition !== pin.edition ||
      typeof sheet?.url !== 'string') return false;
  try {
    const url=new URL(sheet.url);
    if (url.protocol !== 'https:' || url.username || url.password) return false;
    url.hash='';
    return url.href === pin.url;
  } catch {
    return false;
  }
}

export const reviews=rules.map(([id,page,title,checks,action])=>{
  const product=materialReference.find(p=>p.id===id);
  const sheet=getMaterialSheetGuide(id);
  const source=product && isReviewedLayerSource(id,sheet) ? sheet.url.split('#')[0]+'#page='+page : null;
  return {id,page,title,checks,action,source,product:product?.name ?? id,revision:source ? sheet.edition : undefined,sha256:source ? sheet.sha256 : undefined};
});

export function reviewLayer(id,hash,values){
  const rule=reviews.find(r=>r.id===id);
  if (!rule?.source || typeof hash!=='string' || hash!==rule.sha256 || !Array.isArray(values) || values.length!==rule.checks.length)
    return {status:'unknown'};
  for (const [index,check] of rule.checks.entries()){
    const v=values[index],numeric=Array.isArray(check);
    if(numeric ? !Number.isFinite(v) : typeof v!=='boolean')return {status:'unknown',index};
    if(numeric ? (check[3]?v<=check[1]:v<check[1]) || v>(check[2]??Infinity) : !v)
      return {status:'stop',index,action:rule.action};
  }
  return {status:'review'};
}
