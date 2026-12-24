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

const translations={
  'cl51-uncured':[
    ['Первый слой ещё не затвердел','Не наносите второй слой. Сверьте условия высыхания и состояние слоя с техническим описанием. Если второй слой уже нанесён или сцепление сомнительно, не закрывайте плиткой. Зафиксируйте участок и передайте прорабу на повторный осмотр.'],
    ['First coat has not cured','Do not apply the next coat. Check drying conditions and the layer against the data sheet. If already recoated or adhesion is doubtful, do not tile. Record the area and request a foreman inspection.']],
  'cl152-open-joint':[
    ['Примыкание без ленты перед закрытием','Остановите облицовку и проверьте узел. Лента устанавливается между слоями системы. Укладка поверх произвольной готовой облицовки не подтверждена. Если участок закрыт, согласуйте вскрытие и повторную герметизацию с прорабом.'],
    ['Tape missing at a junction before covering','Stop tiling and verify the detail. The tape goes between system layers. Application over arbitrary finished tiling is unverified. If covered, agree opening and resealing with the foreman.']],
  'cr66-dry-intercoat':[
    ['Первый слой высох до нанесения второго','Не применяйте порядок CL 51. Для CR 66 указано нанесение мокрым по мокрому. Ремонт сухого слоя не подтверждён. Отметьте участок и время, не закрывайте его, согласуйте подготовку после осмотра.'],
    ['First coat dried before recoating','Do not follow the CL 51 procedure. CR 66 specifies wet on wet. Repair of the dry coat is unverified. Record location and time, leave exposed and agree on preparation after inspection.']],
  'w112-uncertain-joints':[
    ['Стыки слоёв или крепёж не проверены перед закрытием','Не закрывайте участок. Сверьте стыки и крепления обоих слоёв с W112 и проектом. Укажите доступный слой. Согласуйте замену после проверки, не применяйте схему W111.'],
    ['Layer joints or fixings unchecked before covering','Keep exposed. Check joints and fixings on both layers against W112 and the design. Record the accessible layer. Agree any replacement after inspection. Do not apply W111 details.']],
  'topcem-pronto-unbonded-unverified-work-joint':[
    ['Несвязанная стяжка, стык после перерыва не подтверждён','Не закрывайте стык до осмотра. Для прерванной укладки несвязанной Topcem Pronto описан рабочий шов с поперечными стержнями. Сверьте редакцию с упаковкой и зафиксируйте узел для осмотра. Ремонт затвердевшего стыка не подтверждён.'],
    ['Unbonded screed joint unverified after interruption','Do not cover before inspection. For interrupted unbonded Topcem Pronto the sheet describes a working joint with transverse rods. Check the edition against the package and document the joint for inspection. The sheet does not verify repair of a hardened joint.']]
};

export function mountDefectGuidance(root) {
  if (!root) return () => {};
  const doc=root.ownerDocument, select=root.querySelector('select'), result=root.querySelector('[data-defect-guidance-result]');
  const ui = localizedUi(doc, 'qualityDefects');
  const localized=id=>translations[id]?.[({ru:0,en:1})[doc.documentElement?.lang]];
  const options=new Map();
  for (const [id,item] of Object.entries(guidance)) {
    const option=doc.createElement('option');
    option.value=id;options.set(id,option);
    select.append(option);
  }
  function titles(){
    for(const [id,option] of options){
      const item=guidance[id];
      option.textContent=item.product+' · '+(localized(id)?.[0]??item.condition);
    }
  }
  titles();
  if (doc.documentElement && doc.defaultView?.MutationObserver) {
    new doc.defaultView.MutationObserver(()=>{titles();render();}).observe(doc.documentElement,{attributes:true,attributeFilter:['lang']});
  }
  function render() {
    result.replaceChildren();
    const item=guidanceForDefect(select.value);
    if (!item) return;
    const text=doc.createElement('p'), link=doc.createElement('a');
    text.textContent=localized(select.value)?.[1]??item.action;
    link.href=item.source;link.target='_blank';link.rel='noopener noreferrer';
    ui.text(link, 'manufacturer');
    result.append(text,link);
  }
  select.addEventListener('change',render);
  return () => { select.value='';render();root.dispatchEvent?.(new Event('reset-repair-review')); };
}
