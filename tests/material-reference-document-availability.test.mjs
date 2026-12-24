import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderMaterialReference } from '../modules/material-reference.js';
import { mountAppLanguage } from '../modules/app-language.js';

function assertDocumentAvailability(renderMaterialReference, mountAppLanguage, assert) {
  const all=[];
  class Node {
    constructor(tag='div') { this.tag=tag; this.children=[]; this.value=''; this.attrs=new Map(); all.push(this); }
    get childElementCount() { return this.children.filter(n=>n instanceof Node).length; }
    append(...items) { this.children.push(...items); }
    setAttribute(key,value) { this.attrs.set(key,value); }
    getAttribute(key) { return this.attrs.get(key)??null; }
    removeAttribute(key) { this.attrs.delete(key); }
    addEventListener(name,cb) { this[name]=cb; }
    querySelector(query) { return this.refs?.[query] ?? null; }
  }
  const root=new Node(), products=new Node(), search=new Node(), scan=new Node(), empty=new Node();
  scan.refs={'[role="status"]':new Node(),form:new Node(),'input[type="file"]':new Node()};
  root.ownerDocument={documentElement:{},addEventListener(){},createElement:tag=>new Node(tag),
    querySelectorAll:selector=>all.filter(node=>node.getAttribute(selector.slice(1,-1))!==null)};
  root.refs={'[data-reference-products]':products,'[data-reference-search]':search,
    '[data-reference-empty]':empty,'[data-reference-scan]':scan};
  root.querySelectorAll=()=>[];
  const i18n=mountAppLanguage({document:root.ownerDocument,storage:null});
  renderMaterialReference(root);
  search.value='Knauf Kurt';
  search.input();
  const product=products.children.find(card=>card.children[0]?.textContent.includes('Knauf Kurt'));
  assert.equal(product.hidden,false);
  assert.equal(empty.hidden,true);
  const links=product.children.filter(node=>node?.tag==='a');
  assert.equal(links.length,1);
  assert.equal(links[0].textContent,'Сторінка виробника');
  assert.equal(links[0].href,'https://knauf.com/uk-UA/p/produkt/strichka-kurt-10435_0150');
  const note=product.children.find(node=>node?.getAttribute?.('data-i18n')==='manufacturerDocs.sheetNotIndexed');
  assert.ok(note);
  for (const [locale,message] of Object.entries({"uk":"У довіднику немає окремого посилання на технічний лист.","ru":"В справочнике нет отдельной ссылки на технический лист.","en":"The directory has no separate link to a technical data sheet."})) {
    i18n.setLanguage(locale);
    assert.equal(note.textContent,message);
    assert.equal(search.value,'Knauf Kurt');
  }
  const card=prefix=>products.children.find(row=>row.children[0]?.textContent.startsWith(prefix));
  const hasMissing=entry=>entry.children.some(node=>node?.getAttribute?.('data-i18n')==='manufacturerDocs.sheetNotIndexed');
  const farbex = card('Farbex фінішна акрилова шпаклівка ·');
  assert.equal(farbex.children.filter(node=>node?.tag==='a')[1]?.href,'https://my.farbex.ua/ru/portal/pdfgen/31?download=true&lang=ua');
  assert.equal(hasMissing(farbex),false);
  const polymer = card('Knauf Polymer Finish ·');
  const polymerLinks = polymer.children.filter(node=>node?.tag==='a');
  assert.deepEqual(polymerLinks.map(link=>[link.textContent,link.href]), [
    ['Сторінка виробника','https://knauf.com/uk-UA/p/produkt/shpaklivka-polymer-finish-20875_0150'],
    ['Технічний лист','https://knauf.com/api/download-center/v1/assets/c33ccbf3-c6e3-4ac0-ae50-cb19caddda4c?country=ua&download=true'],
  ]);
  assert.equal(hasMissing(polymer),false);
  const juta = card('JUTA JUTAFOL D 140 SPECIÁL ·');
  const jutaLinks = juta.children.filter(node=>node?.tag==='a');
  assert.deepEqual(jutaLinks.map(link=>[link.textContent,link.href]), [
    ['Сторінка виробника','https://eshop.juta.cz/produkty/psf/podstresni-folie/jutafol-d-140-special-140g-m2-p60f81f6b583507e750af5734'],
    ['Технічний лист виробника (чеською)','https://eshop.juta.cz/media/nezarazene/tl-jutafol-d-140-sp-cz.pdf'],
  ]);
  assert.equal(hasMissing(juta),false);
  for (const [name, url] of [
    ['Ceresit CT 16 Quartzcontact ·', 'https://datasheets.tdx.henkel.com/CERESIT-CT-16-uk_UA.pdf'],
    ['Ceresit CT 19 Бетонконтакт ·', 'https://datasheets.tdx.henkel.com/CERESIT-CT-19-uk_UA.pdf'],
    ['Ceresit CT 48 Silicone Self Clean ·', 'https://datasheets.tdx.henkel.com/CERESIT-CT-48-uk_UA.pdf'],
    ['Ceresit CT 54 Silicate Aero ·', 'https://datasheets.tdx.henkel.com/CERESIT-CT-54-uk_UA.pdf'],
    ['Ceresit CL 152 ·', 'https://datasheets.tdx.henkel.com/CERESIT-CL-152-uk_UA.pdf'],
  ]) {
    const entry = card(name);
    const [page, sheet] = entry.children.filter(node=>node?.tag==='a');
    assert.equal(page.textContent,'Сторінка виробника');
    assert.equal(sheet?.textContent,'Технічний лист');
    assert.equal(sheet.href,url);
    assert.equal(hasMissing(entry),false);
  }
  assert.equal(hasMissing(card('Knauf Rotband ·')),false);
  assert.equal(hasMissing(card('Mapei Topcem Pronto ·')),false);
}

test('material cards distinguish a manufacturer page from a missing direct technical data sheet',()=>{
  assertDocumentAvailability(renderMaterialReference,mountAppLanguage,assert);
});
