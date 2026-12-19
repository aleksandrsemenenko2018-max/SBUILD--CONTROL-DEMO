import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { mountAppLanguage } from '../modules/app-language.js';

const app = readFileSync(new URL('../app.html', import.meta.url), 'utf8');
const start = app.indexOf('for(const q of r.data||[]){const line=document.createElement("div");line.className="item";');
const end = app.indexOf('\n const movement=describeRequestProgress', start);
const rowSource = app.slice(start, end);

test('worker history translates known request states without changing row order or user text', () => {
  assert.ok(start >= 0 && end > start);
  const nodes = [];
  const document = {
    documentElement: {}, addEventListener() {},
    querySelectorAll: selector => selector === '[data-i18n]' ? nodes.filter(node => node.getAttribute('data-i18n')) : [],
    createElement() {
      const attrs = new Map();
      const node = {textContent:'', children:[], append(...children){ this.children.push(...children); },
        setAttribute:(key,value)=>attrs.set(key,value), getAttribute:key=>attrs.get(key),
        removeAttribute:key=>attrs.delete(key)};
      nodes.push(node);
      return node;
    }
  };
  const i18n = mountAppLanguage({document});
  const rows = [];
  const statuses = ['requested','approved','ordered','delivered','rejected','legacy_value'];
  const data = statuses.map((status, i) => ({status, material_name:'Шпаклівка '+i, quantity:2, unit:'кг', work_type:'Фініш'}));
  const text = node => node.textContent + node.children.map(text).join('');
  new Function('document','i18n','r','rows',rowSource+'\nrows.push(line); }')(document,i18n,{data},rows);
  const originals = [...rows];
  for (const [locale, expected] of [
    ['uk',['Подано','Погоджено','Замовлено','Доставлено','Відхилено']],
    ['ru',['Подано','Согласовано','Заказано','Доставлено','Отклонено']],
    ['en',['Requested','Approved','Ordered','Delivered','Rejected']]
  ]) {
    i18n.setLanguage(locale);
    assert.equal(rows.length, originals.length);
    rows.forEach((row, i) => assert.equal(row, originals[i]));
    assert.deepEqual(rows.map(text), [...expected,'legacy_value'].map((state,i)=>'Шпаклівка '+i+' · 2 кг · Фініш · '+state));
  }
});
