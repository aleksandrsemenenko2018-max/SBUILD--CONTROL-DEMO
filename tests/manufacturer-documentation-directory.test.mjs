import assert from 'node:assert/strict';
import { test } from 'node:test';
import { manufacturerDocumentationForQuery, renderManufacturerDirectory } from '../modules/manufacturer-documentation-directory.js';

import { mountAppLanguage } from '../modules/app-language.js';

test('unknown model can be searched on one named official catalogue without sharing the app query',()=>{
  const found=manufacturerDocumentationForQuery('КНАУФ: Невідома модель QA');
  assert.equal(found.name,'Knauf');
  assert.equal(new URL(found.url).hostname,'knauf.com');
  assert.doesNotMatch(found.url,/model|QA|Невідома/u);
  assert.equal(new URL(manufacturerDocumentationForQuery('СІ́КА запит').url).hostname,'ukr.sika.com');
  assert.equal(new URL(manufacturerDocumentationForQuery('Бауміт невідома модель').url).hostname,'baumit.ua');
  assert.equal(manufacturerDocumentationForQuery('Mapei або Baumit'),null);
  assert.equal(manufacturerDocumentationForQuery('Knauf або Sika'),null);
  assert.equal(manufacturerDocumentationForQuery('https://www.ceresit.ua'),null);
  assert.equal(manufacturerDocumentationForQuery('Невідомий бренд'),null);
});

test('official fallback covers the indexed product brands and preserves compound manufacturer scope', () => {
  const cases = [
    ['Knauf Insulation внутрішня-позиція-QA', 'Knauf Insulation', 'knauf.com', '/uk-UA/tools/download-center'],
    ['JUTAFOL внутрішня-позиція-QA', 'JUTA', 'eshop.juta.cz', '/produkty'],
    ['Снєжка внутрішня-позиція-QA', 'Śnieżka', 'www.sniezka.ua', '/vyroby'],
    ['Caparol внутрішня-позиція-QA', 'Caparol', 'www.caparol.ua', '/produkti'],
    ['Farbex внутрішня-позиція-QA', 'Farbex', 'farbex.ua', '/catalog-products/'],
  ];
  for (const [query, name, hostname, pathname] of cases) {
    const result = manufacturerDocumentationForQuery(query);
    assert.equal(result?.name, name);
    const url = new URL(result.url);
    assert.equal(url.protocol, 'https:');
    assert.equal(url.hostname, hostname);
    assert.equal(url.pathname, pathname);
    assert.doesNotMatch(result.url, /QA|[?&](?:q|search)=/i);
    if (name === 'Knauf Insulation') assert.equal(url.searchParams.get('division[0]'), 'Knauf Insulation');
  }
  assert.equal(manufacturerDocumentationForQuery('Knauf Insulation + Knauf W112'), null);
  assert.equal(manufacturerDocumentationForQuery('JUTA або Caparol'), null);
  assert.equal(manufacturerDocumentationForQuery('Farbextra без точної марки'), null);
});

test('manufacturer fallback switches labels in place without changing destination', () => {
  const all=[];
  const make=()=>{
    const attrs=new Map();
    const node={children:[],get childElementCount(){return this.children.length;},
      getAttribute:k=>attrs.get(k)??null,setAttribute:(k,v)=>attrs.set(k,v),
      append(...nodes){this.children.push(...nodes);},replaceChildren(){this.children=[];}};
    all.push(node);
    return node;
  };
  const document={documentElement:{},createElement:make,
    querySelectorAll:selector=>all.filter(node=>node.getAttribute(selector.slice(1,-1))!==null),addEventListener(){}};
  const root=make(), query={value:'Knauf QA незнана модель',addEventListener(){}};
  root.ownerDocument=document;
  const i18n=mountAppLanguage({document,storage:null});
  renderManufacturerDirectory(root,query);
  const [anchor,,note]=root.children[0].children, url=anchor.href;
  assert.equal(url,'https://knauf.com/uk-UA/tools/download-center?language%5B0%5D=uk');
  for (const [locale, title, expectedNote] of [["uk","Документи виробника Knauf","Якщо потрібної позиції немає у довіднику, введіть назву вручну на сайті виробника. Звірте редакцію технічного листа і ринок постачання."],["ru","Документы производителя Knauf","Если нужной позиции нет в справочнике, введите название вручную на сайте производителя. Проверьте редакцию технического листа и рынок поставки."],["en","Manufacturer documents: Knauf","If the item is not in the directory, enter its name on the manufacturer’s site. Check the technical sheet revision and supply market."]]) {
    i18n.setLanguage(locale);
    assert.equal(anchor.textContent,title);
    assert.equal(note.textContent,expectedNote);
    assert.equal(root.children[0].children[0],anchor);
    assert.equal(anchor.href,url);
    assert.equal(query.value,'Knauf QA незнана модель');
  }
});

test('Mapei fallback opens the verified Ukrainian catalogue without passing the model query', () => {
  const catalogue = 'https://www.mapei.com/ua/uk/materialy-i-tekhnichni-rishennia/spysok-materialiv';
  for (const query of ['Mapei QA unnamed product', 'Мапей невідома модель QA']) {
    const result = manufacturerDocumentationForQuery(query);
    assert.deepEqual(result, { name: 'Mapei', url: catalogue });
  }
});
