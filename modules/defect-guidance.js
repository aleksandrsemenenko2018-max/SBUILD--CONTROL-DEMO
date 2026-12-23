import { localizedUi } from './app-language.js';

const guidance = Object.freeze({
  'cl51-uncured': Object.freeze({
    product:'Ceresit CL 51 Express', condition:'Перший шар ще не затвердів',
    source:'https://www.ceresit.ua/catalog/oblicjuvannja/polimerna-hidroizoljacija/produkti.html/ceresit-cl-51/SAP_0201SKC013R0.html',
    action:'Не наносьте наступний шар на незатверділий перший. Звірте умови висихання і стан шару з технічним описом. Якщо другий шар уже нанесений або зчеплення сумнівне, не закривайте плиткою: зафіксуйте ділянку і передайте виконробу на повторний огляд.',
  }),
  'cl152-open-joint': Object.freeze({
    product:'Ceresit CL 152 з CL 51', condition:'Примикання залишилося без стрічки до закриття',
    source:'https://www.ceresit.ua/catalog/oblicjuvannja/hidroizolicijni-stricky/produkti.html/ceresit-cl-152/SAP_0201SMC013Q6.html',
    action:'Зупиніть облицювання й перевірте відповідність вузлу. Стрічка працює між шарами системи; технічний опис не підтверджує, що її можна наклеїти поверх будь-якого готового облицювання. Для вже закритої ділянки спосіб відкриття і повторної герметизації погодьте з виконробом.',
  }),
  'cr66-dry-intercoat': Object.freeze({
    product:'Ceresit CR 66', condition:'Перший шар висох, другий не нанесено',
    source:'https://www.ceresit.ua/catalog/gidroizolicija/elastycna-cementna-hidroizoljacija/produkti.html/ceresit-cr-66/SAP_0201WJC014C4.html',
    action:'Не продовжуйте за схемою CL 51. Для CR 66 виробник указує мокрим по мокрому, але цей опис не підтверджує спосіб відновлення вже сухого шару. Зафіксуйте ділянку й час нанесення, не закривайте та погодьте повторну підготовку після огляду.',
  }),
  'w112-uncertain-joints': Object.freeze({
    product:'Knauf W112.ua', condition:'Стики шарів або кріплення не звірені перед закриттям',
    source:'https://knauf.com/uk-UA/sistemi/sistemi-sukhogo-budivnictva/sistemi-stin/w11',
    action:'Не закривайте ділянку до огляду. Звірте фактичні стики і кріплення обох шарів саме із системою W112 та проєктом. Зафіксуйте, який шар доступний для огляду; заміну або перекладання погодьте після перевірки, а не за схемою W111.',
  }),
  'topcem-pronto-unbonded-unverified-work-joint': Object.freeze({
    product:'Mapei Topcem Pronto', condition:'Незчеплена стяжка: після перерви вузол стику не підтверджено',
    source:'https://cdnmedia.mapei.com/docs/librariesprovider57/products-documents/1_00209_topcem-pronto_en_5c131bd0c38e4a01bab21ddf791e0175.pdf?sfvrsn=e2828a21_0#page=3',
    action:'Не закривайте стик покриттям до огляду. Для перерваного укладання незчепленої Topcem Pronto техлист описує окремий вузол робочого стику з поперечними стрижнями. Звірте редакцію з упаковкою, зафіксуйте фактичний вузол і передайте на огляд; спосіб ремонту вже затверділого стику цей лист не підтверджує.',
  }),
});

export function guidanceForDefect(id) {
  return Object.hasOwn(guidance,id) ? guidance[id] : null;
}

export function mountDefectGuidance(root) {
  if (!root) return () => {};
  const doc=root.ownerDocument, select=root.querySelector('select'), result=root.querySelector('[data-defect-guidance-result]');
  const ui = localizedUi(doc, 'qualityDefects');
  for (const [id,item] of Object.entries(guidance)) {
    const option=doc.createElement('option');
    option.value=id;option.textContent=item.product+' · '+item.condition;
    select.append(option);
  }
  function render() {
    result.replaceChildren();
    const item=guidanceForDefect(select.value);
    if (!item) return;
    const text=doc.createElement('p'), link=doc.createElement('a');
    text.textContent=item.action;
    link.href=item.source;link.target='_blank';link.rel='noopener noreferrer';
    ui.text(link, 'manufacturer');
    result.append(text,link);
  }
  select.addEventListener('change',render);
  return () => { select.value='';render(); };
}
