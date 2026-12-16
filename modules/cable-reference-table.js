import { getAppLanguage } from './app-language.js';

const copperPVC = Object.freeze({
 '1.5': Object.freeze([13,15,17.5]),
 '2.5': Object.freeze([17.5,20,24]),
 '4': Object.freeze([23,27,32]),
 '6': Object.freeze([29,34,41]),
});
export const cableReferenceSource = 'https://www.electrical-installation.org/enwiki/General_method_for_cable_sizing';
export const cableReferenceMethods = Object.freeze(['A2','B2','C']);
export const cableReferenceAreas = Object.freeze([1.5,2.5,4,6]);

export function cableReferenceCurrent({ area, method, copper, insulation, loaded, ambient, grouped }={}) {
  if(typeof area!=='number' || copper!==true || insulation!=='PVC' || loaded!==3 || ambient!==30 ||
    grouped!==false || !Object.hasOwn(copperPVC,String(area)))return null;
  const index=cableReferenceMethods.indexOf(method);
  return index<0 ? null : copperPVC[String(area)][index];
}

export function renderCableReference(root) {
  if(!root)return;
  const doc=root.ownerDocument;
  const language=getAppLanguage(doc);
  function add(parent,tag,text,key) {
    const element=doc.createElement(tag);
    if(text)element.textContent=text;
    if(key)language?.setText(element,'cableReference.'+key);
    parent.append(element);return element;
  }
  const detail=add(root,'details');
  const heading=add(detail,'summary','Кабелі: довідкові струми за способом прокладання','title');
  heading.id=root.id ? root.id+'-cable-title' : 'cable-reference-title';
  add(detail,'p','Довідкова таблиця, не підбір кабелю або автомата. Мідь, ізоляція ПВХ, три навантажені жили, одне коло без групування, повітря 30 °C, температура жили 70 °C. Методи прокладання звіряються за схемою у джерелі.','conditions');
  const region=add(detail,'div');
  region.setAttribute('role','region');
  region.setAttribute('aria-labelledby',heading.id);
  region.tabIndex=0;
  region.style.overflowX='auto';
  const table=add(region,'table');
  table.style.minWidth='30rem';
  add(table,'caption','Довідковий струм, А','caption');
  const headings=add(add(table,'thead'),'tr');
  add(headings,'th','Переріз, мм²','area').scope='col';
  for(const method of cableReferenceMethods)add(headings,'th',method).scope='col';
  const body=add(table,'tbody');
  for(const area of cableReferenceAreas){
    const row=add(body,'tr');
    add(row,'th',area.toLocaleString('uk-UA')).scope='row';
    for(const method of cableReferenceMethods){
      const amps=cableReferenceCurrent({area,method,copper:true,insulation:'PVC',loaded:3,ambient:30,grouped:false});
      const current=add(row,'td',amps.toLocaleString('uk-UA'));
      current.style.textAlign='end';
      current.style.fontVariantNumeric='tabular-nums';
    }
  }
  add(detail,'p','Не беріть ці цифри як допустимі для інших умов. Потрібно звірити матеріал та ізоляцію, кількість навантажених жил, температуру, групування, падіння напруги, коротке замикання, захист і чинні умови проєкту.','warning');
  const link=add(detail,'a','Electrical Installation Guide: таблиця G20 і методи прокладання');
  link.href=cableReferenceSource;link.target='_blank';link.rel='noopener noreferrer';
}
