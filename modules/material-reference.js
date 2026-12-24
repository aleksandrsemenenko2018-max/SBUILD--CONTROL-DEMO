import { sheetGuides } from './material-sheet-guides.js';
import { localizedUi } from './app-language.js';
import { renderManufacturerDirectory } from './manufacturer-documentation-directory.js';
import { renderCableReference } from './cable-reference-table.js';
import { checkCn69Handoff, cn69 } from './cn69-specification.js';

export const materialReference = [
  {"id":"mapei-topcem-pronto","name":"Mapei Topcem Pronto","type":"Напівсуха цементна стяжка","source":"https://cdnmedia.mapei.com/docs/librariesprovider57/products-documents/1_00209_topcem-pronto_en_5c131bd0c38e4a01bab21ddf791e0175.pdf?sfvrsn=e2828a21_0","note":"Суміш для влаштування стяжки з ущільненням. Спершу оберіть проєктну схему: зчеплена чи на розділювальному шарі. Воду беріть за листом упаковки, не додавайте до суміші, що почала тужавіти, а перед покриттям перевірте залишкову вологість."},
  {"id":"sikafiber-ppm12","name":"SikaFiber PPM-12","type":"Поліпропіленова мікрофібра для цементної стяжки","source":"https://ukr.sika.com/uk/building-solution/conscrete-solutions/commercial-concrete/87846/sikafiber-ppm-12.html","technicalSheet":"https://ukr.sika.com/dms/getdocument.get/d1c1398e-bd7b-4269-9b8f-a717a589c151/sikafiber_ppm-12.pdf","note":"Застосовується для зменшення раннього усадкового тріщиноутворення. Не вважайте мікрофібру заміною конструктивної сітки. Армування, шви й вузли біля труб визначає проєкт."},
  {"id":"knauf-w111","name":"Knauf W111.ua","type":"Одношарова гіпсокартонна перегородка","source":"https://knauf.com/uk-UA/sistemi/sistemi-sukhogo-budivnictva/sistemi-stin/w11","technicalSheet":"https://knauf.com/api/download-center/v1/assets/73f7fba6-c571-4535-9ef7-c4c0d5e87b65?country=ua&download=true&locale=uk-UA","note":"Ненесуча перегородка на одинарному металевому каркасі. Перевірте тип плит, допустиму висоту, дверні вузли й примикання у таблицях саме W111."},
  {"id":"knauf-w112","name":"Knauf W112.ua","type":"Двошарова гіпсокартонна перегородка","source":"https://knauf.com/uk-UA/sistemi/sistemi-sukhogo-budivnictva/sistemi-stin/w11","technicalSheet":"https://knauf.com/api/download-center/v1/assets/73f7fba6-c571-4535-9ef7-c4c0d5e87b65?country=ua&download=true&locale=uk-UA","note":"Одинарний каркас з двома шарами обшивки з кожного боку. Тип плит, порядок зміщення швів і кріплення беріть із вузлів W112; кроки не переносіть з одношарової системи."},
  {"id":"knauf-d112","name":"Knauf D112.ua","type":"Підвісна стеля ГКЛ","source":"https://knauf.com/uk-UA/sistemi/sistemi-sukhogo-budivnictva/sistemi-stel/d11","technicalSheet":"https://knauf.com/api/download-center/v1/assets/e8fc91a3-446b-4403-86b9-c7d2646ee902?country=ua&download=true&locale=uk-UA","note":"Стеля на металевому каркасі; до монтажу звірте основу, схему підвісів, масу обшивки, додаткові навантаження та вузли примикання з проєктом і таблицею D112."},
  {"id":"jutadach-135","name":"JUTA JUTADACH 135","type":"Дифузійна підпокрівельна мембрана","source":"https://eshop.juta.cz/produkty/psf/podstresni-folie/jutadach-135-140g-m2-p60f81f6b583507e750af571f","technicalSheet":"https://eshop.juta.cz/media/nezarazene/tl-jutadach-135-cz.pdf","note":"Зовнішній підпокрівельний шар для скатних дахів. До монтажу звірте ухил, основу, примикання та вентиляцію з чинним посібником JUTA. Це не внутрішній паробар’єр."},
  {"id":"jutafol-d140","name":"JUTA JUTAFOL D 140 SPECIÁL","type":"Підпокрівельна гідрозахисна плівка","source":"https://eshop.juta.cz/produkty/psf/podstresni-folie/jutafol-d-140-special-140g-m2-p60f81f6b583507e750af5734","note":"Плівка для окремих підпокрівельних схем. Не вважайте її еквівалентом контактної дифузійної мембрани: допустимий вузол і зазори перевіряйте в актуальній інструкції виробника.","supplementalTechnicalSheet":{"url":"https://eshop.juta.cz/media/nezarazene/tl-jutafol-d-140-sp-cz.pdf","label":"Технічний лист виробника (чеською)"}},
  {"id":"homeseal-lds-100","name":"Knauf Insulation HOMESEAL LDS 100","type":"Внутрішня пароізоляційна мембрана","source":"https://pim.knaufinsulation.com/files/download/productblad_knauf_insulation_homeseal_lds_100__504865.pdf","note":"Внутрішній повітро- й пароконтрольний шар дерев’яних конструкцій. Безперервність стиків і добір системних стрічок звіряйте з виробником; не замінює зовнішню покрівельну мембрану."},
  {"id":"unifit-035","name":"Knauf Insulation UNIFIT 035","type":"Мінеральна вата для скатного даху","source":"https://knauf.com/uk-UA/p/produkt/unifit-035-23911_4218","technicalSheet":"https://knauf.com/api/download-center/v1/assets/1a0ea001-5be4-4078-bea4-81d256102164?country=ua&download=true","note":"Утеплювач для конструкцій без прямого навантаження на вату. Проєкт визначає товщину та поєднання шарів; не використовуйте як настил чи самостійний вологозахисний шар."},
  {"id":"baumit-mpi25","name":"Baumit MPI 25","type":"Цементно-вапняна штукатурка","source":"https://baumit.ua/produkti/shtukaturki-dlya-mehanizovanogo-nanesennya/cementno-vapnyani-shtukaturki","note":"Для цементно-вапняного штукатурення всередині. Не плутайте з легкою версією MPI 25 L: технологію підготовки та рекомендований шар звіряйте за конкретним мішком.","technicalSheet":"https://baumit.ua/files/ua/pdf_files/pds_mpi_25_bua_uk_14549.pdf"},
  {"id":"acryl-putz-st10","name":"Śnieżka ACRYL-PUTZ ST10 Start","type":"Гіпсова стартова та фінішна шпаклівка","source":"https://www.sniezka.ua/produkt/acryl-putz-st10-start","note":"Суха суміш для внутрішнього вирівнювання; попри назву лінійки, ST10 має гіпсове в’яжуче. Окремі виїмки підготовлюйте за технічним листом.","technicalSheet":"https://www.sniezka.ua/file/products/__ST10_1.pdf"},
  {"id":"knauf-polymer-finish","name":"Knauf Polymer Finish","type":"Полімерна фінішна шпаклівка","source":"https://knauf.com/uk-UA/p/produkt/shpaklivka-polymer-finish-20875_0150","note":"Суха суміш для фінішу. Не змішуйте з готовою шпаклівкою в тарі; для підготовки основи та замішування відкрийте лист саме цього продукту. Для Knauf Polymer Finish температура поверхні й повітря має бути не нижче +10 °C під час нанесення і до повного висихання.","technicalSheet":"https://knauf.com/api/download-center/v1/assets/c33ccbf3-c6e3-4ac0-ae50-cb19caddda4c?country=ua&download=true"},
  {"id":"farbex-acrylic-filler","name":"Farbex фінішна акрилова шпаклівка","type":"Акрилова фінішна шпаклівка","source":"https://farbex.ua/products/shpaklivka-finishna-akrilova/","note":"Готова гладь для фінішу стін та стель. Перед фарбуванням перевірте сумісність наступного шару і умови висихання за картою виробника.","technicalSheet":"https://my.farbex.ua/ru/portal/pdfgen/31?download=true&lang=ua"},
  {"id":"caparol-latex-satin-20","name":"Caparol Latex Satin 20","type":"Латексна інтер’єрна фарба","sourceLabel":"Технічна інформація виробника №324","source":"https://www.caparol.ua/caparol_pim_import/caparol_ua/products/ti/260564/TI_LatexSatin_20_UA.pdf","note":"Інтер’єрна латексна фарба із шовковистим блиском. Підготовка відрізняється для бетону, гіпсу й поглинальних основ; звірте відповідний розділ документа."},
  {"id":"ct48","name":"Ceresit CT 48 Silicone Self Clean","type":"Силіконова фасадна фарба","source":"https://www.ceresit.ua/catalog/uteplennja-fasadiv/fasadni-farby/produkti.html/ceresit-ct-48/SAP_0201IFC014J6.html","note":"Для мінеральної поверхні; до фарбування перевірте сухість, міцність і рівномірність поглинання. Сумісність зі старим шаром звіряйте за технічним описом.","technicalSheet":"https://datasheets.tdx.henkel.com/CERESIT-CT-48-uk_UA.pdf"},
  {"id":"ct54","name":"Ceresit CT 54 Silicate Aero","type":"Силікатна фасадна фарба","source":"https://www.ceresit.ua/catalog/uteplennja-fasadiv/fasadni-farby/produkti.html/ceresit-ct-54/SAP_0201IFC014J9.html","note":"Лугостійка силікатна фарба для мінеральних основ. Не підміняйте силіконовою або змішаною фарбою лише за схожою назвою: склад і основи перевіряйте окремо.","technicalSheet":"https://datasheets.tdx.henkel.com/CERESIT-CT-54-uk_UA.pdf"},
  {"id":"ct19","name":"Ceresit CT 19 Бетонконтакт","type":"Контактна ґрунтівка","source":"https://www.ceresit.ua/catalog/oblicjuvannja/gruntivky-kontaktni/produkti.html/ceresit-ct-19/SAP_0201SOC014F8.html","note":"Створює шорсткість і поліпшує зчеплення, зокрема на підготовленому бетоні. Не усуває вологість або руйнування основи.","technicalSheet":"https://datasheets.tdx.henkel.com/CERESIT-CT-19-uk_UA.pdf"},
  {"id":"ct16","name":"Ceresit CT 16 Quartzcontact","type":"Ґрунтуюча фарба під декоративну штукатурку","source":"https://www.ceresit.ua/catalog/uteplennja-fasadiv/grunt-farby/produkti.html/ceresit-ct-16/SAP_0201IGC014E8.html","note":"Контактний шар для декоративних штукатурок. Призначення відрізняється від просочувальної ґрунтівки; звірте тип основи й фінішу.","technicalSheet":"https://datasheets.tdx.henkel.com/CERESIT-CT-16-uk_UA.pdf"},
  {
    id: 'rotband', name: 'Knauf Rotband', type: 'Гіпсова штукатурка',
    packageCodes: { '4820113531378': '30 кг' },
    source: 'https://knauf.com/uk-UA/p/produkt/shtukaturka-rotband-10001_0150',
    technicalSheet: 'https://knauf.com/api/download-center/v1/assets/1c201f80-1106-4ca3-908e-6e5ab0e7d3b0?country=ua&download=true',
    consumption: { quantity: 8.5, unit: 'кг/м²', thicknessMm: 10 },
    note: 'Витрата наведена для шару 10 мм. Для іншої основи чи товщини перевірте технічний лист.'
  },
  {
    id: 'rotband-finish', name: 'Knauf Rotband Finish', type: 'Фінішна шпаклівка',
    packageCodes: { '5901793357355': '8 кг' },
    source: 'https://knauf.com/uk-UA/p/produkt/shpaklivka-rotband-finish-20928_0150',
    technicalSheet: 'https://knauf.com/api/download-center/v1/assets/ef516514-9266-48cb-8cb3-79eee4291a50?country=ua&download=true&locale=uk-UA',
    note: 'Перед розрахунком звірте тип суміші та фасування з технічною документацією. Наступний шар наносіть лише після висихання попереднього. Час висихання залежить від температури й відносної вологості.'
  },
  {
    id: 'ct17', name: 'Ceresit CT 17', type: 'Ґрунтівка',
    source: 'https://www.ceresit.ua/catalog/vnutrisne-ozdoblennja/gruntivky/produkti.html/ceresit-ct-17/SAP_0201JAC014F1.html',
    technicalSheet: 'https://datasheets.tdx.henkel.com/CERESIT-CT-17-uk_UA.pdf',
    note: 'Призначена для підготовки мінеральних поверхонь. Перевірте стан та поглинання основи.'
  },
  {
    id: 'cl51', name: 'Ceresit CL 51 Express', type: 'Полімерна гідроізоляція',
    source: 'https://www.ceresit.ua/catalog/oblicjuvannja/polimerna-hidroizoljacija/produkti.html/ceresit-cl-51/SAP_0201SKC013R0.html',
    technicalSheet: 'https://datasheets.tdx.henkel.com/CERESIT-CL-51-uk_UA.pdf',
    note: 'Під облицювання у вологих приміщеннях, крім басейнів. Технічний лист для України наводить 0,4–2,1 кг/м² на два шари залежно від основи.'
  },
  {
    id: 'cl152', name: 'Ceresit CL 152', type: 'Гідроізоляційна стрічка',
    source: 'https://www.ceresit.ua/catalog/oblicjuvannja/hidroizolicijni-stricky/produkti.html/ceresit-cl-152/SAP_0201SMC013Q6.html',
    technicalSheet: 'https://datasheets.tdx.henkel.com/CERESIT-CL-152-uk_UA.pdf',
    note: 'Стрічка для кутів, швів, примикань та проходів комунікацій. Довжину визначайте за фактичними розмірами та вимогами технічного листа.'
  },
  {
    id: 'uniflott', name: 'Knauf Uniflott', type: 'Гіпсова шпаклівка для стиків',
    source: 'https://knauf.com/uk-UA/p/produkt/shpaklivka-uniflott-10132_0150',
    technicalSheet: 'https://knauf.com/api/download-center/v1/assets/c58091b3-1635-41d3-9cdc-5c8b31c4cf9c?country=ua&download=true&locale=uk-UA',
    packageCodes: { '4003982245694': '5 кг', '4003982245687': '25 кг' },
    note: 'Технологію шпаклювання визначають крайки плити. Приклади витрати нижче стосуються одношарової обшивки плитами КНАУФ HRAK 12,5 мм.',
    consumptionExamples: [
      { condition: 'Шви стелі', quantity: 0.3, unit: 'кг/м²' },
      { condition: 'Шви стіни', quantity: 0.5, unit: 'кг/м²' },
      { condition: 'Шви облицювання', quantity: 0.25, unit: 'кг/м²' }
    ]
  },
  {
    id: 'cr66', name: 'Ceresit CR 66', type: 'Двокомпонентна еластична гідроізоляція',
    technicalSheet: 'https://datasheets.tdx.henkel.com/CERESIT-CR-66-uk_UA.pdf',
    source: 'https://www.ceresit.ua/catalog/gidroizolicija/elastycna-cementna-hidroizoljacija/produkti.html/ceresit-cr-66/SAP_0201WJC014C4.html',
    note: 'Підготуйте міцну рівну шорстку мінеральну основу та зволожте її перед нанесенням. Сухий компонент А додають у рідкий компонент B; не замінюйте B водою. Наступні шари наносять мокрим по мокрому. Не переносьте сюди інтервал висихання першого шару CL 51.',
  },
  {
    id: 'kurt', name: 'Knauf Kurt', type: 'Паперова армувальна стрічка',
    source: 'https://knauf.com/uk-UA/p/produkt/strichka-kurt-10435_0150',
    packageCodes: { '4003982200822': '25 м', '4003982200846': '75 м' },
    note: 'Стрічка шириною 50 мм для армування стиків. Кількість визначайте за довжиною стиків, для яких проєкт або технічний лист передбачає армування.'
  },
  {
    id: 'cn69', name: cn69.name, type: 'Самовирівнювальна суміш',
    source: 'https://www.ceresit.ua/catalog/pidlogi/materialy-dlja-vlastuvannja-pidloh-samovyrivnjuval-ni-sumisi/produkti.html/ceresit-cn-69/SAP_0201TAC013Z0.html',
    technicalSheet: cn69.technicalSheet,
    note: 'Для міцної бетонної або цементно-піщаної основи перед підлоговим покриттям. Верхня межа шару 40 мм. Шар 2 мм допускається лише за умов технічного листа.',
    consumptionExamples: [{ condition: 'Суха суміш, на кожен 1 мм товщини', quantity: cn69.dryKgPerSquareMetrePerMm, unit: 'кг/м²' }]
  },
  {
    id: 'ce40', name: 'Ceresit CE 40 Aquastatic', type: 'Заповнювач плиткових швів',
    source: 'https://www.ceresit.ua/catalog/oblicjuvannja/elastycni-zapovnjuvaci-sviv/produkti.html/ceresit-ce-40-aquastatic/SAP_0201SGC013M9.html',
    technicalSheet: 'https://datasheets.tdx.henkel.com/CERESIT-CE-40-uk_UA.pdf',
    note: 'Для швів 1–6 мм. Приклади витрати залежать від розміру плитки й ширини шва. Звичайні міжплиткові шви заповнюйте лише після затвердіння клею. Для деформаційних швів і примикань сантехніки технічний лист вказує герметик Ceresit CS 25 MicroProtect, а не CE 40.',
    consumptionExamples: [
      { condition: 'Мозаїка 2 × 2 см, шов 2 мм', quantity: 0.6, unit: 'кг/м²' },
      { condition: 'Мозаїка 5 × 5 см, шов 3 мм', quantity: 0.7, unit: 'кг/м²' },
      { condition: 'Плитка 15 × 15 см, шов 3 мм', quantity: 0.4, unit: 'кг/м²' }
    ]
  },
  {
    id: 'ct190', name: 'Ceresit CT 190 MW Flex', type: 'Суміш для мінераловатного утеплення',
    source: 'https://www.ceresit.ua/catalog/uteplennja-fasadiv/sumisi-dlja-priklejuvannja-ta-armuvannja/produkti.html/ceresit-ct-190/SAP_0201IAC014F9.html',
    technicalSheet: 'https://datasheets.tdx.henkel.com/CERESIT-CT-190-uk_UA.pdf',
    note: 'Передбачено окремі операції приклеювання плит та влаштування армованого шару. Витрату вибирайте за операцією та станом основи. За українським техописом для фасадних плит з пінополістиролу не застосовуйте CT 190 MW Flex: CT 83 передбачена лише для приклеювання, CT 85 — для приклеювання та армованого шару.',
    consumptionExamples: [
      { condition: 'Приклеювання мінераловатних плит', quantity: 6, unit: 'кг/м²' },
      { condition: 'Армований захисний шар', quantity: 4, maximum: 6, unit: 'кг/м²' }
    ]
  },
  {
    id: 'ct325', name: 'Ceresit CT 325', type: 'Фасадна армувальна склосітка',
    source: 'https://www.ceresit.ua/catalog/uteplennja-fasadiv/suputni-materialy/produkti.html/ceresit-ct-325/SAP_0201IJC014H2.html',
    technicalSheet: 'https://datasheets.tdx.henkel.com/CERESIT-CT-325-uk_UA.pdf',
    note: 'Для захисного шару систем Ceretherm. Під час підрахунку врахуйте перекриття смуг щонайменше 10 см і діагональне підсилення кутів прорізів.'
  }
];

const productById = new Map(materialReference.map(product => [product.id, product]));
const documentedPairs = [
  {
    products: ['ct17', 'cl51'],
    text: 'Ceresit вказує CT 17 для підготовки основи перед нанесенням CL 51. Звірте основу й умови застосування з технічним описом CL 51.',
    source: productById.get('cl51').source
  },
  {
    products: ['cl152', 'cr66'],
    text: 'У системі CR 66 виробник допускає CL 152 на примиканнях, кутах, швах та біля проходів. Закладіть стрічку в перший шар і накрийте другим; умови нанесення перевірте за технічним описом CR 66.',
    source: productById.get('cl152').source
  },
  {
    products: ['cl152', 'cl51'],
    text: 'Виробник вказує стрічку CL 152 для кутів, швів і проходів комунікацій у системі CL 51.',
    source: productById.get('cl152').source
  },
  {
    products: ['uniflott', 'kurt'],
    text: 'Knauf наводить Kurt як армування для Uniflott на стиках плит з крайками AK, SFK або крайками різних типів. Схему для інших крайок визначайте за технічним листом системи.',
    source: productById.get('uniflott').technicalSheet
  },
  {
    products: ['ct17', 'cn69'],
    text: 'Технічний лист CN 69 використовує CT 17 у схемі підготовки тріщин. Для їх заповнення лист окремо вказує CN 69 із добавкою CC 83.',
    source: productById.get('cn69').technicalSheet
  },
  {
    products: ['ct190', 'ct325'],
    state: 'example',
    text: 'Ceresit наводить CT 190 MW Flex і CT 325 в одному виконаному фасадному утепленні з мінеральною ватою. Цей приклад не підтверджує сумісність або послідовність шарів для іншого об’єкта. Звірте склад системи та армування з проєктом.',
    source: 'https://www.ceresit.ua/objects/tserkvi-kovcheg.html'
  }
];

export function checkMaterialPair(first, second) {
  if (!first || !second || first === second) return { state: 'incomplete', text: 'Оберіть два різні матеріали.' };
  const match = documentedPairs.find(({ products }) => products.includes(first) && products.includes(second));
  return match
    ? { state: match.state ?? 'documented', text: match.text, source: match.source }
    : { state: 'unknown', text: 'Для цієї пари підтвердження в довіднику немає. Перевірте технічні листи обох виробників.' };
}

const materialBrandAliases = Object.freeze({
  'фарбекс':'farbex', 'капарол':'caparol', 'капароль':'caparol', 'юта':'juta', 'снєжка':'sniezka', 'сніжка':'sniezka',
  'церезіт':'ceresit', 'церезит':'ceresit', 'кнауф':'knauf', 'сіка':'sika', 'сика':'sika', 'мапей':'mapei', 'бауміт':'baumit', 'баумит':'baumit',
});

function materialSearchTerms(value) {
  const normalized = String(value).normalize('NFKC').toLocaleLowerCase('uk')
    .normalize('NFD').replace(/\u0301/gu, '').normalize('NFC');
  // Mix-ups between Cyrillic and Latin letters on known labelled product codes
  // are common. Restrict normalization to known prefixes adjacent to a number.
  const codes = normalized.replace(/ś/g,'s').replace(/ż/g,'z')
    .replace(/(^|[^\p{L}\p{N}])(mpi|st|ppm|d|lds)[\s\u2010\u2011-]*(\d+)(?![\p{L}\p{N}])/gu, '$1$2 $3')
    .replace(/(^|[^\p{L}\p{N}])([cс][etrlmnетлмн])[\s\u2010\u2011-]*(\d+)(?![\p{L}\p{N}])/gu,
    (_, boundary, prefix, number) => boundary + prefix.replace(/[естлмн]/g,
      letter => ({'е':'e','с':'c','т':'t','л':'l','м':'m','н':'n'})[letter]) + ' ' + number);
  // Drawings may separate the letters and digits of these exact indexed codes.
  // Join them without guessing another system, manufacturer or size.
  const systems = codes.replace(/(^|[^\p{L}\p{N}])(w[\p{Zs}\t\u2010\u2011-]+11[12]|d[\p{Zs}\t\u2010\u2011-]+112)(?![\p{L}\p{N}])/gu,
    (_, boundary, system) => boundary + system.replace(/[\p{Zs}\t\u2010\u2011-]+/gu, ''));
  return (systems.match(/[\p{L}\p{N}]+/gu) ?? []).map(term => Object.hasOwn(materialBrandAliases, term) ? materialBrandAliases[term] : term);
}

export function getMaterialSheetGuide(id) {
  if (!Object.hasOwn(sheetGuides, id)) return null;
  const guide = sheetGuides[id];
  const source = productById.get(guide.sourceId ?? id);
  if (!source) return null;
  return { ...guide, url: source.technicalSheet ?? source.supplementalTechnicalSheet?.url ?? source.source };
}

export function searchMaterialDocumentation(query) {
  const compact = String(query).replace(/\s+/g, '');
  const terms = materialSearchTerms(/^[a-f0-9]{64}$/i.test(compact) ? compact : query);
  return materialReference.filter(product => {
    const searchable = materialSearchTerms(product.name + ' ' + product.type + ' ' + product.id);
    const guide = sheetGuides[product.id];
    return terms.every(term => searchable.includes(term) || guide?.sha256 === term || guide?.codes?.includes(term));
  });
}

export function checkCt17Substrate({ substrate, absorption, condition }) {
  const source = productById.get('ct17').technicalSheet;
  if (substrate === 'mineral' && absorption === 'absorbent' && condition === 'prepared') {
    return { state: 'documented', source, text: 'Вбирна мінеральна основа відповідає наведеному виробником застосуванню CT 17.' };
  }
  return { state: 'unknown', source, text: 'Для цих умов підтвердження сумісності в довіднику немає.' };
}

export function checkPrimerSubstrate({ product, substrate, absorption, condition, finish }) {
  if (!product || product === 'ct17') return checkCt17Substrate({ substrate, absorption, condition });
  const primer = productById.get(product);
  if (!['ct19','ct16'].includes(product)) return { state: 'unknown', text: 'Цієї ґрунтівки немає в матриці.' };
  const source = primer.technicalSheet || primer.source;
  if (condition === 'prepared' && product === 'ct19'
      && substrate === 'concrete' && absorption === 'dense' && finish === 'plaster') {
    return { state: 'documented', source, text: 'Підготовлений щільний бетон під штукатурку є одним із застосувань CT 19.' };
  }
  if (condition === 'prepared' && product === 'ct16'
      && substrate === 'mineral' && ['dense','absorbent'].includes(absorption) && finish === 'decorative') {
    return { state: 'documented', source, text: 'Підготовлена мінеральна основа під декоративну штукатурку відповідає застосуванню CT 16.' };
  }
  return { state: 'unknown', source, text: 'Для цих умов підтвердження сумісності в довіднику немає.' };
}


export function evaluateCl51Sequence(input) {
  const sheet = productById.get('cl51').technicalSheet;
  const tape = productById.get('cl152').source;
  const result = (state, text, source = sheet) => ({ state, text, source });
  if (input.scope !== 'interior-tiled-wet-room')
    return result('hold', 'Цей сценарій лише для вологого приміщення під плитку, без постійного занурення.');
  if (input.substrate !== 'prepared-mineral')
    return result('hold', 'Спочатку підтвердьте суху, міцну, очищену мінеральну основу. За іншої основи звірте технічний лист окремо.');
  if (!input.primed && input.secondStarted)
    return result('hold', 'Другий шар уже розпочато без підтвердженої підготовки. Не закривайте дефект ґрунтовкою або плиткою, потрібен огляд.');
  if (!input.primed && input.firstCured)
    return result('hold', 'Перший шар уже затвердів без підтвердженої підготовки. Не ґрунтуйте поверх нього: спочатку потрібен огляд.');
  if (!input.primed)
    return result('next', 'Проґрунтуйте підготовлену основу CT 17 за технічним листом; не наносіть гідроізоляцію на непідготовлену основу.');
  if (input.secondStarted && (!input.firstCured || input.junctions === 'required-pending' || input.junctions === 'unverified'))
    return result('hold', 'Не продовжуйте: другий шар розпочато без перевірки твердіння першого або примикань. Не закривайте роботу до огляду.', tape);
  if (!['required-pending','taped','not-required'].includes(input.junctions))
    return result('hold', 'Перед нанесенням перевірте кути, шви та проходи комунікацій і зафіксуйте, де потрібна стрічка.', tape);
  if (input.junctions === 'required-pending' && input.firstCured)
    return result('hold', 'Перший шар уже затвердів, а потрібну стрічку не закладено. Не закривайте примикання другим шаром до огляду.');
  if (input.junctions === 'required-pending')
    return result('next', 'Укладіть CL 152 у перший шар у потрібних стиках і примиканнях. Стрічку має покривати другий шар.', tape);
  if (input.junctions === 'taped' && !input.firstCured)
    return result('hold', 'Стрічку вже закладено. Дочекайтеся твердіння першого шару; не наносіть другий до твердіння.');
  if (!input.firstCured)
    return result('next', 'Нанесіть перший шар рівномірно. Не починайте другий, доки перший не затвердіє.');
  if (!input.secondStarted)
    return result('next', 'Нанесіть другий шар перехресними рухами, перевірте загальну товщину й відсутність пропусків.');
  return result('review', 'Перед облицюванням перевірте суцільність, примикання та готовність покриття за технічним листом. Позначки не замінюють огляд.');
}

// This is a separate handoff after the second coat, not a new approval route.
// The Ukrainian Express data sheet is authoritative for this named variant.
export function evaluateCl51TilingHandoff({exact=false,inspected=false,conditions=false,elapsed=null}={}) {
  const source = productById.get('cl51').technicalSheet;
  const result = (state,text) => ({state,text,source});
  if (exact!==true) return result('hold','Потрібні точна назва CL 51 Express і український технічний лист. Для іншої редакції цей строк не використовуйте.');
  if (inspected!==true) return result('hold','Підтвердьте завершення другого шару та огляньте покриття і примикання.');
  if (conditions!==true) return result('hold','За невідомих або відмінних умов не робіть висновок лише за часом. Звірте готовність за листом виробника й на місці.');
  if (!Number.isInteger(elapsed)||elapsed<0||elapsed>9999) return result('hold','Вкажіть повні години після фактичного завершення другого шару.');
  if (elapsed<16) return result('hold','Ще не минуло 16 годин після нанесення другого шару. Не починайте облицювання.');
  return result('review','Мінімальний строк за українським листом минув. Перед плиткою підтвердьте готовність на місці; це не автоматичне приймання робіт.');
}

function cr66LayerGuidance({ prepared, component, multilayer, previous }) {
  if (previous === 'dried')
    return 'Не наносіть наступний шар за цією схемою: технічний лист не дозволяє переносити метод нанесення по свіжому на висохлий шар. Звірте подальші дії з виробником.';
  if (!prepared)
    return 'Підтвердьте підготовлену мінеральну основу: перед першим нанесенням вона має бути вологою, але не мокрою.';
  if (!component)
    return 'Підтвердьте приготування суміші саме з компонентом B. Не замінюйте його водою.';
  if (!multilayer)
    return 'Спочатку звірте, чи потрібні кілька шарів CR 66 у вашій схемі. Кількість і товщину цей контроль не визначає.';
  if (previous === 'not-started')
    return 'Нанесіть перший шар рівномірно, в одному напрямку, без пропусків. Оберігайте його від швидкого висихання.';
  if (previous === 'wet')
    return 'Нанесіть наступний шар по свіжому попередньому, перпендикулярно до його напрямку. Це не замінює огляду та приймання.';
  return 'Не починайте наступний шар, поки не перевірено фактичний стан попереднього. Не використовуйте строки іншої суміші.';
}

export function findMaterialByBarcode(value) {
  if (typeof value !== 'string' || !/^\d{13}$/.test(value.trim())) return null;
  const code = value.trim();
  for (const product of materialReference) {
    if (Object.hasOwn(product.packageCodes ?? {}, code)) {
      return { product, packageSize: product.packageCodes[code] };
    }
  }
  return null;
}

export async function readMaterialPhoto(file, Detector = globalThis.BarcodeDetector, decode = globalThis.createImageBitmap) {
  if (!file || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 12 * 1024 * 1024) {
    throw new Error('Оберіть фото JPG, PNG або WebP до 12 МБ.');
  }
  if (!Detector || !decode || !(await Detector.getSupportedFormats()).includes('ean_13')) {
    throw new Error('Цей браузер не читає штрихкоди з фото. Введіть цифри зі штрихкоду вручну.');
  }
  const bitmap = await decode(file);
  try {
    const detector = new Detector({ formats: ['ean_13'] });
    const detected = await detector.detect(bitmap);
    const codes = [...new Set(detected.map(item => item.rawValue).filter(value => /^\d{13}$/.test(value)))];
    if (!codes.length) throw new Error('Штрихкод на фото не прочитано.');
    if (codes.length > 1) throw new Error('На фото кілька штрихкодів. Зніміть одну упаковку.');
    return findMaterialByBarcode(codes[0]);
  } finally {
    bitmap.close();
  }
}

const dryliningWorkflow = Object.freeze({
  "knauf-w111": [
    "До робіт звірте W111 у проєкті: висоту, плиту, отвори та примикання. Для спеціальних вимог обирайте відповідний системний вузол, а не універсальне рішення.",
    "Перед обшивкою перевірте напрямні UW і стійки CW за схемою перегородки; не підставляйте довільний крок.",
    "Звірте одношарову обшивку з обох боків, розкладку стиків і кріплення за таблицею W111. Закрийте та задокументуйте приховані роботи лише після перевірки."
  ],
  "knauf-w112": [
    "Звірте в проєкті W112 і саме двошарову обшивку з кожного боку; не переносіть графік кріплення з W111.",
    "Перевірте металевий каркас, вузли дверей і примикання за схемою обраної конструкції.",
    "Сплануйте зміщення стиків та порядок кріплення окремо для кожного шару; перевіряйте перший шар до закриття другим."
  ],
  "knauf-d112": [
    "Перед роботою звірте тип перекриття, допустиме навантаження, масу обшивки та передбачені проєктом підвіси і точки кріплення.",
    "Перевірте, яка решітка передбачена системним вузлом: основні та несучі металеві профілі або окрема схема з несучими профілями.",
    "До обшивки перевірте вирівнювання і вузли примикання. Будь-яка заміна підвісу, кроку, кількості шарів чи додаткове навантаження потребує окремої звірки за D11 і проєктом."
  ]
});
export function getDryliningWorkflow(id) {
  if (!Object.hasOwn(dryliningWorkflow,id)) return null;
  const product = materialReference.find(item=>item.id===id);
  return { source:product.technicalSheet, steps:[...dryliningWorkflow[id]] };
}

const screedWorkflow=Object.freeze({
  'mapei-topcem-pronto': {
    bonded: 'Для зчепленої стяжки звірте стан мінеральної основи, контактний шар і укладання по ньому за технічним листом.',
    separated: 'Для стяжки на розділювальному шарі звірте матеріал підкладки, периметральні відокремлення та шви. Не застосовуйте схему зчепленого варіанта.',
    separatedReinforcement: 'Для незчепленої Topcem Pronto Mapei окремо описує зварну арматурну сітку або конструктивну фібру саме Mapefibre ST30. Це довідка для цієї суміші, не дозвіл на заміну проєктного армування чи підміну ST30 усадковою мікрофіброю. Вузол над трубами перевіряйте окремо.',
    floating: 'Для плаваючої стяжки звірте стисливість ізоляції, проєктну товщину, навантаження й потрібне армування. Не беріть товщину з таблиці зчепленої конструкції.',
    finish: 'Замішуйте з водою за листом виробника, ущільніть і вирівняйте. Перед покриттям перевірте залишкову вологість методом, придатним для цієї стяжки.',
  },
  'sikafiber-ppm12': {
    scope: 'Мікрофібра призначена для контролю раннього усадкового тріщиноутворення. Це не перевірка несучої здатності.',
    reinforcement: 'Якщо проєкт вимагає конструктивну сітку або інше армування, не замінюйте їх цією фіброю без нового підтвердження проєктувальника.',
    details: 'Звірте дозування і змішування за технічною картою, а шви, перетини труб і товщину за проєктом.',
  },
});
export function getScreedWorkflow(id) {
  if (!Object.hasOwn(screedWorkflow,id)) return null;
  const product=materialReference.find(item=>item.id===id);
  return { ...screedWorkflow[id], source:product.technicalSheet || product.source };
}

const topcemPipeSheet = 'https://cdnmedia.mapei.com/docs/librariesprovider25/products-documents/1_00209_topcem-pronto_en_07a9ebfae5de4064ac46642cae9af968.pdf?sfvrsn=5cfbabb_0#page=3';

export function topcemPipeMeshCheck({sheetConfirmed=false, layout='', meshConfirmed=false, coverMm=null}={}) {
  const result = (state, text) => ({state, text, source:topcemPipeSheet});
  if (sheetConfirmed !== true || layout !== 'unbonded-over-pipes')
    return result('hold', 'Звірте редакцію листа з упаковкою та підтвердьте незчеплену Topcem Pronto над трубами за проєктом. Не переносіть перевірку на іншу схему.');
  if (meshConfirmed !== true)
    return result('hold', 'Потрібне проєктне підтвердження легкої сталевої арматури над трубами. Поліпропіленова мікрофібра не є автоматичною заміною. Інші варіанти майстер не погоджує тут.');
  if (!Number.isFinite(coverMm) || coverMm < 20)
    return result('hold', 'Для цієї схеми технічний лист вимагає щонайменше 20 мм над трубою. Звірте фактичну товщину й вимоги проєкту.');
  return result('review', 'Перевірено лише мінімальне покриття над трубою за цим листом. Сітку, загальну товщину, шви та навантаження підтверджують за проєктом до укладання.');
}

export function renderMaterialReference(root) {
  const doc = root.ownerDocument;
  const ui = localizedUi(doc, 'manufacturerDocs');
  const add = (parent, tag, text) => {
    const node = doc.createElement(tag);
    node.textContent = text;
    parent.append(node);
    return node;
  };
  const link = (parent, text, href) => {
    const node = add(parent, 'a', text);
    node.href = href;
    node.target = '_blank';
    node.rel = 'noopener noreferrer';
    return node;
  };
  const list = root.querySelector('[data-reference-products]');
  renderCableReference(root.querySelector('[data-cable-reference]'));
  const query = root.querySelector('[data-reference-search]');
  renderManufacturerDirectory(root.querySelector('[data-manufacturer-directory]'),query);
  const emptySearch = root.querySelector('[data-reference-empty]');
  const cards = new Map();
  for (const product of materialReference) {
    const section = add(list, 'div', '');
    cards.set(product.id, section);
    add(section, 'h3', product.name + ' · ' + product.type);
    add(section, 'p', product.note);
    const guide = getMaterialSheetGuide(product.id);
    if (guide) {
      const details = add(section, 'details', '');
      details.setAttribute('data-sheet-guide', product.id);
      ui.text(add(details, 'summary', ''), 'guide.title');
      ui.text(add(details, 'p', ''), 'guide.' + product.id);
      ui.text(link(details, '', guide.url), 'guide.' + product.id + '.source');
      ui.text(add(details, 'p', ''), 'guide.hash');
      add(details, 'code', guide.sha256.match(/.{8}/g).join(' '));
      if (guide.codes) ui.text(add(details, 'p', ''), 'guide.codes', { message: guide.codes.join(', ') });
    } else {
      ui.text(add(section, 'p', ''), 'guide.unknown');
    }
    if (product.id === 'cr66') {
      const details = add(section, 'details', '');
      details.setAttribute('data-reference-cr66-sequence', '');
      add(details, 'summary', 'Перевірка шарів CR 66');
      const form = add(details, 'fieldset', '');
      add(form, 'legend', 'Умови нанесення за технічним листом');
      const checkbox = text => {
        const label = add(form, 'label', '');
        const input = add(label, 'input', '');
        input.type = 'checkbox';
        label.append(text);
        return input;
      };
      const prepared = checkbox('Підготовлена мінеральна основа була вологою, але не мокрою');
      const component = checkbox('Суміш приготовано з компонентом B за технічним листом');
      const multilayer = checkbox('За проєктом і технічним листом потрібні кілька шарів CR 66');
      for (const [value, text] of [
        ['unknown', 'Стан попереднього шару не перевірено'],
        ['not-started', 'Перший шар ще не розпочато'],
        ['wet', 'Попередній шар ще свіжий'],
        ['dried', 'Попередній шар висох'],
      ]) {
        const label = add(form, 'label', '');
        const input = add(label, 'input', '');
        input.type = 'radio';
        input.name = 'reference-cr66-layer';
        input.value = value;
        input.checked = value === 'unknown';
        label.append(text);
      }
      const advice = add(details, 'p', '');
      advice.setAttribute('role', 'status');
      const update = () => {
        advice.textContent = cr66LayerGuidance({
          prepared: prepared.checked, component: component.checked, multilayer: multilayer.checked,
          previous: form.querySelector('input[type="radio"]:checked')?.value,
        });
      };
      form.addEventListener('input', update);
      link(details, 'Український технічний лист CR 66', product.technicalSheet);
      update();
    }
    if (product.id === 'cn69') {
      const details = add(section, 'details', '');
      details.setAttribute('data-reference-cn69-handoff', '');
      add(details, 'summary', 'CN 69: коли переходити до наступного етапу');
      const fields = add(details, 'fieldset', '');
      add(fields, 'legend', 'Стан шару CN 69 Nivel Super');
      const conditionsLabel = add(fields, 'label', '');
      const conditions = add(conditionsLabel, 'input', '');
      conditions.type = 'checkbox';
      conditionsLabel.append('Умови відповідали технічному листу: 20 ± 2 °C та 55 ± 5%');
      const numberInput = (labelText,step) => {
        const label = add(fields, 'label', labelText + ' ');
        const input = add(label, 'input', '');
        input.type = 'number';
        input.min = '0';
        input.step = step;
        return input;
      };
      const thickness = numberInput('Фактична товщина шару, мм','any');
      const hours = numberInput('Повні години після укладання','1');
      const moisture = numberInput('Виміряна вологість, % CM','any');
      const nextStep = add(fields, 'fieldset', '');
      add(nextStep, 'legend', 'Наступний етап');
      for (const [value,text] of [
        ['walking','Технологічне пересування'],
        ['ceramic','Керамічна плитка'],
        ['dispersion','Покриття на водно-дисперсійному клеї'],
        ['solvent','Покриття на клеї з органічним розчинником'],
      ]) {
        const label = add(nextStep,'label','');
        const radio = add(label,'input','');
        radio.type = 'radio';
        radio.name = 'reference-cn69-next';
        radio.value = value;
        label.append(text);
      }
      const roomLabel = add(fields,'label','Приміщення для облицювання плиткою ');
      const ceramicRoom = add(roomLabel,'select','');
      for (const [value,text] of [
        ['', 'Оберіть умови приміщення'],
        ['normal', 'Приміщення без високого зволоження'],
        ['wet-unconfirmed', 'Вологе приміщення: додаткову гідроізоляцію не підтверджено'],
        ['wet-confirmed', 'Вологе приміщення: додаткову гідроізоляцію підтверджено'],
      ]) {
        const option = add(ceramicRoom,'option',text);
        option.value = value;
      }
      const advice=add(details,'p','');
      advice.setAttribute('role','status');
      const update = () => {
        const next = nextStep.querySelector('input:checked')?.value;
        roomLabel.hidden = next !== 'ceramic';
        advice.textContent = checkCn69Handoff({
          conditions: conditions.checked, thickness: thickness.valueAsNumber, hours: hours.valueAsNumber,
          moisture: moisture.valueAsNumber, next, ceramicRoom: ceramicRoom.value,
        });
      };
      fields.addEventListener('input',update);
      link(details, 'Український технічний лист CN 69',cn69.technicalSheet);
      update();
    }
    const sequence = getDryliningWorkflow(product.id);
    if (sequence) {
      const details = add(section, 'details', '');
      add(details, 'summary', 'Послідовність перевірок перед монтажем');
      const steps = add(details, 'ol', '');
      for (const step of sequence.steps) add(steps, 'li', step);
      link(details, 'Системні вузли та таблиці виробника', sequence.source);
    }
    const screed=getScreedWorkflow(product.id);
    if (screed) {
      const details=add(section,'details','');
      add(details,'summary','Перевірки схеми стяжки та армування');
      const steps=add(details,'ul','');
      for(const [key,note] of Object.entries(screed)) if(key!=='source') add(steps,'li',note);
      link(details,'Технічна карта матеріалу',screed.source);
      if(product.id==='mapei-topcem-pronto') {
        const check=add(details,'details','');
        add(check,'summary','Незчеплена стяжка Topcem Pronto над трубами');
        const makeCheck=(text) => {
          const label=add(check,'label','');
          const input=add(label,'input','');
          input.type='checkbox';
          label.append(text);
          return input;
        };
        const sheet=makeCheck('Звірено редакцію технічного листа з матеріалом.');
        const layout=makeCheck('За проєктом це незчеплена стяжка над трубами.');
        const mesh=makeCheck('За проєктом підтверджено сталеву арматуру над трубами.');
        const label=add(check,'label','Фактичне покриття над трубою, мм ');
        const cover=add(label,'input','');
        cover.type='number';
        cover.min='0';
        cover.step='any';
        const response=add(check,'p','');
        response.setAttribute('role','status');
        const update=()=>{
          const outcome=topcemPipeMeshCheck({sheetConfirmed:sheet.checked,layout:layout.checked?'unbonded-over-pipes':'',
            meshConfirmed:mesh.checked,coverMm:cover.valueAsNumber});
          response.textContent=outcome.text;
        };
        for(const input of [sheet,layout,mesh,cover]) input.addEventListener('input',update);
        link(check,'Лист Mapei, розділ про незчеплені стяжки',topcemPipeSheet);
        update();
      }
    }
    if (product.consumption) {
      const { quantity, unit, thicknessMm } = product.consumption;
      add(section, 'p', 'Орієнтовна витрата: ' + quantity.toLocaleString('uk-UA') + ' ' + unit + ' при ' + thicknessMm + ' мм.');
    }
    if (product.consumptionExamples) {
      add(section, 'h4', 'Орієнтовна витрата за технічним листом');
      const examples = add(section, 'ul', '');
      for (const { condition, quantity, maximum, unit } of product.consumptionExamples) {
        const value = quantity.toLocaleString('uk-UA') + (maximum === undefined ? '' : '–' + maximum.toLocaleString('uk-UA'));
        add(examples, 'li', condition + ' · ' + value + ' ' + unit);
      }
    }
    link(section, product.sourceLabel ?? 'Сторінка виробника', product.source);
    if (product.technicalSheet) {
      section.append(' · ');
      link(section, 'Технічний лист', product.technicalSheet);
    } else if (product.supplementalTechnicalSheet) {
      section.append(' · ');
      link(section, product.supplementalTechnicalSheet.label, product.supplementalTechnicalSheet.url);
    } else if (!/\.pdf(?:[?#]|$)/i.test(product.source)) {
      ui.text(add(section, 'p', ''), 'sheetNotIndexed');
    }
  }
  query?.addEventListener('input', () => {
    const matches = new Set(searchMaterialDocumentation(query.value).map(product => product.id));
    for (const [id, card] of cards) card.hidden = !matches.has(id);
    emptySearch.hidden = matches.size !== 0;
  });
  const scan = root.querySelector('[data-reference-scan]');
  const status = scan.querySelector('[role="status"]');
  const setMatch = match => {
    ui.clear(status);
    if (match) ui.plain(status, match.product.name + ' · ' + match.packageSize);
    else ui.text(status, 'barcodeMissing');
    if (match) {
      status.append(' · ');
      ui.text(link(status, '', match.product.source), 'barcodeManufacturer');
    }
  };
  const codeForm = scan.querySelector('form');
  const photo = scan.querySelector('input[type="file"]');
  let scanVersion = 0;
  let photoOwnsResult = false;
  codeForm.addEventListener('input', event => {
    if (event.target !== codeForm.elements.code) return;
    scanVersion++;
    photoOwnsResult = false;
    ui.clear(status);
  });
  codeForm.addEventListener('submit', event => {
    event.preventDefault();
    scanVersion++;
    photoOwnsResult = false;
    setMatch(findMaterialByBarcode(codeForm.elements.code.value));
  });
  photo.addEventListener('change', async () => {
    const current = ++scanVersion;
    const file = photo.files[0];
    if (!file) {
      if (photoOwnsResult) ui.clear(status);
      photoOwnsResult = false;
      return;
    }
    photoOwnsResult = true;
    ui.clear(status);
    ui.text(status, 'barcodeLoading');
    try {
      const match = await readMaterialPhoto(file);
      if (scanVersion === current) setMatch(match);
    } catch (error) {
      if (scanVersion === current) {
        const key = new Map([
          ['Оберіть фото JPG, PNG або WebP до 12 МБ.','barcodeFile'],
          ['Цей браузер не читає штрихкоди з фото. Введіть цифри зі штрихкоду вручну.','barcodeUnsupported'],
          ['Штрихкод на фото не прочитано.','barcodeUnreadable'],
          ['На фото кілька штрихкодів. Зніміть одну упаковку.','barcodeMultiple']
        ]).get(error.message);
        if (key) ui.text(status,key); else ui.plain(status,error.message);
      }
    }
  });
  const selects = [...root.querySelectorAll('[data-reference-pair] select')];
  const result = root.querySelector('[data-reference-result]');
  for (const select of selects) {
    for (const product of materialReference) {
      add(select, 'option', product.name).value = product.id;
    }
    select.addEventListener('change', () => {
      const answer = checkMaterialPair(...selects.map(input => input.value));
      result.textContent = answer.text;
      if (answer.source) {
        result.append(' ');
        link(result, answer.state === 'example' ? 'Приклад виконаного об’єкта' : 'Застосування за даними виробника', answer.source);
      }
    });
  }
  const primer = root.querySelector('[data-reference-primer]');
  const primerForm = primer?.querySelector('form');
  if (primerForm) {
    const result = primer.querySelector('[role=status]');
    primerForm.addEventListener('change', () => { result.replaceChildren(); });
    primerForm.addEventListener('submit', event => {
      event.preventDefault();
      const { primerProduct, substrate, absorption, condition, finish } = primerForm.elements;
      const answer = checkPrimerSubstrate({
        product: primerProduct?.value, finish: finish?.value,
        substrate: substrate.value, absorption: absorption.value, condition: condition.value,
      });
      result.textContent = answer.text + ' ';
      if (answer.source) link(result, 'Технічний лист ' + (primerProduct?.selectedOptions[0]?.textContent || 'CT 17').split(' · ')[0], answer.source);
    });
  }
  const sequence = root.querySelector('[data-reference-cl51-sequence]');
  if (sequence) {
    const form = sequence.querySelector('form');
    const status = sequence.querySelector('[role=status]');
    form.addEventListener('change', () => status.replaceChildren());
    form.addEventListener('submit', event => {
      event.preventDefault();
      const { scope, substrate, primed, junctions, firstCured, secondStarted } = form.elements;
      const answer = evaluateCl51Sequence({ scope:scope.value, substrate:substrate.value,
        primed:primed.checked, junctions:junctions.value, firstCured:firstCured.checked, secondStarted:secondStarted.checked });
      status.textContent = answer.text + ' ';
      link(status, 'Джерело виробника', answer.source);
    });
  }
  const tiling = root.querySelector('[data-reference-cl51-tiling]');
  if (tiling) {
    const form=tiling.querySelector('form');
    const status=tiling.querySelector('[role=status]');
    form.addEventListener('input',()=>status.replaceChildren());
    form.addEventListener('submit',event=>{
      event.preventDefault();
      const {exact,inspected,conditions,elapsed}=form.elements;
      const answer=evaluateCl51TilingHandoff({
        exact:exact.checked,inspected:inspected.checked,conditions:conditions.checked,elapsed:elapsed.valueAsNumber,
      });
      status.textContent=answer.text+' ';
      link(status,'Український технічний лист CL 51 Express',answer.source);
    });
  }
}
