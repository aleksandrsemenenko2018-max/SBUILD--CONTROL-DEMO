import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderMaterialReference } from '../modules/material-reference.js';

function exerciseManualCitation(renderMaterialReference, assert) {
  class Node {
    constructor(tag='div') { this.tag=tag; this.attrs={}; this.events={}; this.children=[]; this.value=''; }
    get textContent() { return this.children.map(child=>typeof child==='string' ? child : child.textContent).join(''); }
    set textContent(value) { this.children=[value]; }
    append(...items) { this.children.push(...items); }
    replaceChildren(...items) { this.children=items; }
    setAttribute(name,value) { this.attrs[name]=value; }
    addEventListener(name,handler) { this.events[name]=handler; }
    descend() { return this.children.filter(item=>item instanceof Node).flatMap(item=>[item,...item.descend()]); }
    querySelector(selector) {
      if (selector.includes(':checked')) return this.descend().find(item=>item.tag==='input' && item.checked);
      return this.refs?.[selector] ?? null;
    }
  }
  const root=new Node(), products=new Node(), search=new Node(), empty=new Node();
  const scan=new Node(), result=new Node(), form=new Node('form'), photo=new Node('input'), barcode=new Node('input');
  form.elements={code:barcode}; scan.refs={'[role="status"]':result,form,'input[type="file"]':photo};
  root.ownerDocument={createElement:tag=>new Node(tag)};
  root.refs={'[data-reference-products]':products,'[data-reference-search]':search,'[data-reference-empty]':empty,
    '[data-reference-scan]':scan};
  root.querySelectorAll=()=>[];
  renderMaterialReference(root);
  const submit=()=>form.events.submit({preventDefault(){}});
  barcode.value='4820113531378';
  submit();
  const first=result.descend().find(item=>item.tag==='a')?.href;
  assert.match(result.textContent,/Knauf Rotband · 30 кг/);
  assert.equal(first,'https://knauf.com/uk-UA/p/produkt/shtukaturka-rotband-10001_0150');
  barcode.value='5901793357355';
  form.events.input?.({target:barcode});
  assert.equal(result.descend().filter(item=>item.tag==='a').length,0);
  assert.equal(result.textContent,'');
  submit();
  assert.match(result.textContent,/Knauf Rotband Finish · 8 кг/);
  assert.notEqual(result.descend().find(item=>item.tag==='a')?.href,first);
}

test('manual material identifier edits dismiss the previous official citation', () => {
  exerciseManualCitation(renderMaterialReference, assert);
});
