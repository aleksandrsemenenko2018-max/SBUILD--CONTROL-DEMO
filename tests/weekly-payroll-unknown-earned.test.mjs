import assert from 'node:assert/strict';
import test from 'node:test';
import { mountWeeklyPayroll } from '../modules/timekeeping-payroll.js';

test('weekly earnings distinguish all rates missing from confirmed zero and a known partial sum', async () => {
  class Element {
    constructor() { this.children=[]; this.events=new Map(); this.fields=new Map(); this.value=''; this.attrs=new Map(); }
    setAttribute(key,value) { this.attrs.set(key,value); }
    getAttribute(key) { return this.attrs.get(key); }
    removeAttribute(key) { this.attrs.delete(key); }
    addEventListener(name,cb) { this.events.set(name,cb); }
    querySelector(key) {
      if(key==='button') return null;
      if(!this.fields.has(key)) {
        const child = new Element();
        if(key==='form') child.elements={ member:new Element() };
        this.fields.set(key,child);
      }
      return this.fields.get(key);
    }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children=children; this.value=children[0]?.value ?? ''; }
    get options() { return this.children; }
    createTHead() { return new Element(); }
    createTBody() { const child=new Element(); this.tBodies=[child]; return child; }
    insertRow() { const child=new Element(); this.append(child); return child; }
    insertCell() { const child=new Element(); this.append(child); return child; }
    get rows() { return this.children; }
    get cells() { return this.children; }
  }
  const doc = Object.assign(new Element(),{createElement:()=>new Element()});
  const panel = Object.assign(new Element(),{ownerDocument:doc});
  const review = panel.querySelector('#weeklyPayrollReview');
  review.ownerDocument=doc;
  const oldDocument=globalThis.document, oldOption=globalThis.Option, oldNode=globalThis.Node;
  globalThis.document=doc; globalThis.Node=Element;
  globalThis.Option=function Option(text,value){Object.assign(this,{text,value});};
  const requests=[];
  const rows=[
    {worker_id:'missing',full_name:'Missing',report_count:2,missing_rate_count:2,earned_amount:'0',paid_amount:null,paid_on:null},
    {worker_id:'zero',full_name:'Zero',report_count:1,missing_rate_count:0,earned_amount:'0',paid_amount:null,paid_on:null},
    {worker_id:'partial',full_name:'Partial',report_count:2,missing_rate_count:1,earned_amount:'9.00',paid_amount:'2.00',paid_on:'2026-11-29'},
  ];
  const sb={async rpc(name,params){requests.push({name,params});return {data:rows,error:null};}};
  try {
    mountWeeklyPayroll({sb,panel,getState:()=>({user:{id:'owner'},profile:{active:true,role:'owner'},projects:[{id:'A',name:'Site'}]})});
    panel.open=true;
    panel.querySelector('#weeklyFinanceDate').value='2026-11-23';
    await panel.querySelector('#weeklyFinanceRefresh').events.get('click')();
    const actual=panel.querySelector('#weeklyFinanceTable').children[0].tBodies[0].rows;
    assert.equal(actual[0].cells[2].textContent,'—');
    const uah = new Intl.NumberFormat('uk-UA', { style: 'currency', currency: 'UAH' });
    assert.equal(actual[1].cells[2].textContent,uah.format(0));
    assert.equal(actual[2].cells[2].textContent,uah.format(9));
    assert.equal(actual[2].cells[3].textContent,uah.format(2));
    assert.deepEqual(requests,[{name:'sbuild_weekly_payout_summary',params:{p_project_id:'A',p_week_start:'2026-11-23'}}]);
  } finally { globalThis.document=oldDocument; globalThis.Option=oldOption; globalThis.Node=oldNode; }
});
