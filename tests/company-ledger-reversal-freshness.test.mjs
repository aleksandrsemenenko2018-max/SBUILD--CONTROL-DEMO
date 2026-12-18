import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {mountCompanyRecordedLedger} from '../modules/company-recorded-ledger.js';
import {mountProjectLedger} from '../modules/project-finance-ledger.js';

test('confirmed project payment reversal invalidates the pending same-period company view', async () => {
  const source=readFileSync(new URL('../app.html',import.meta.url),'utf8');
  const wiring=source.split('\n').find(line=>line.startsWith('const ledger=mountProjectLedger('));
  const fixture=nodes();
  const oldDocument=globalThis.document, oldWindow=globalThis.window, oldOption=globalThis.Option;
  globalThis.document=fixture.doc;
  globalThis.window={prompt:()=> 'Synthetic reversal'};
  globalThis.Option=function Option(text,value){ Object.assign(this,{textContent:text,value}); };
  let paid='2500', companyRequests=0, reversalRequests=0, release;
  let reversalFails=true;
  const companyRow=oldPaid=>({project_id:'project-a', project_name:'Fixture', currency:'UAH',
    charged_cents:'10000', paid_cents:oldPaid, advance_cents:'0', refunded_cents:'0', transport_cents:'0'});
  const db={
    from(name) {
      const data=name==='sbuild_project_finance_balances' ? companyRow(paid) :
        [{ id:'payment', kind:'customer_payment', amount_cents:2500,
          occurred_on:'2026-12-10',description:'Payment',reversed:paid==='0' }];
      return {select(){return this;},eq(){return this;},order(){return this;},
        maybeSingle:async()=>({data}),range:async()=>({data})};
    },
    async rpc(name,params) {
      if(name==='sbuild_owner_company_ledger_period') {
        companyRequests++;
        assert.deepEqual(params,{p_from:'2026-12-01',p_to:'2026-12-31'});
        if(companyRequests===2) {
          const row=companyRow(paid);
          return new Promise(resolve=>{release=()=>resolve({data:[row]});});
        }
        return {data:[companyRow(paid)]};
      }
      assert.equal(name,'sbuild_record_project_finance_entry');
      assert.equal(params.p_kind,'reversal');
      assert.equal(params.p_reverses_entry_id,'payment');
      reversalRequests++;
      if(reversalFails) return {error:{message:'Synthetic not confirmed'}};
      paid='0';
      return {data:params.p_id};
    },
  };
  try {
    const company=mountCompanyRecordedLedger(db,fixture.company,()=> 'owner');
    company.sync();
    fixture.company.open=true;
    const project=Function('mountProjectLedger','sb','user','profile','e','companyRecordedLedger',
      wiring+'\nreturn ledger;')(mountProjectLedger,db,{id:'owner'},{active:true,role:'owner'},
      ()=>({value:'project-a'}),company);
    await project.load();

    const {from,to}=fixture.companyForm.elements;
    from.value='2026-12-01';to.value='2026-12-31';
    const event={preventDefault(){}};
    await fixture.companyForm.onsubmit(event);
    assert.equal(fixture.companyResult.children.length,1);

    const pending=fixture.companyForm.onsubmit(event);
    const reverse=fixture.projectHistory.children[0].children.at(-1);
    await reverse.onclick();
    const notice='Після сторно дані змінилися. Натисніть «Показати операції компанії».';
    assert.equal(reversalRequests,1);
    assert.notEqual(fixture.companyStatus.textContent,notice);
    assert.equal(paid,'2500');

    reversalFails=false;
    await reverse.onclick();
    assert.equal(reversalRequests,2);
    assert.equal(companyRequests,2);
    assert.equal(fixture.companyStatus.textContent,notice);
    release();
    await pending;
    assert.equal(fixture.companyResult.children.length,0);
    assert.equal(fixture.companyStatus.textContent,notice);
    assert.deepEqual([from.value,to.value],['2026-12-01','2026-12-31']);

    await fixture.companyForm.onsubmit(event);
    const body=fixture.companyResult.children[0].children[2];
    assert.match(body.children[0].children[2].textContent,/^0,00/u);
    assert.equal(fixture.companyStatus.textContent,'');
  } finally {
    globalThis.document=oldDocument;globalThis.window=oldWindow;globalThis.Option=oldOption;
  }
});

function nodes(){
  function node(tag='') {
    return { tag,children:[],value:'', open:false, setAttribute(){}, addEventListener(){},
      append(...children){this.children.push(...children);}, replaceChildren(...children){this.children=children;},
      add(o){this.append(o);}, querySelector(){return null;},
      createTHead(){const x=node('thead');this.append(x);return x;},
      createTBody(){const x=node('tbody');this.append(x);return x;},
      createTFoot(){const x=node('tfoot');this.append(x);return x;},
      insertRow(){const x=node('tr');this.append(x);return x;},
      insertCell(){const x=node('td');this.append(x);return x;} };
  }
  const company=node('details'),companyForm=node('form'),companyResult=node('div'), companyStatus=node('p'),submit=node('button');
  companyForm.elements={from:node('input'),to:node('input')};
  companyForm.querySelector=()=>submit;
  company.querySelector=key=>({form:companyForm,'[role=status]':companyStatus,'[data-company-ledger-result]':companyResult})[key];
  const projectForm=node('form');
  projectForm.elements={kind:node('select'),occurredOn:node('input'),amount:node('input'),description:node('input')};
  const fieldset=node('fieldset');
  projectForm.querySelector=key=>key==='fieldset'?fieldset:null;
  const projectHistory=node('ul'), projectPanel=node('details'), projectSummary=node('ul'), chartPanel=node('details'), chartForm=node('form');
  chartForm.elements={mode:node('select'),from:node('input'),to:node('input')};
  projectPanel.open=true;
  const els={projectLedger:projectPanel, projectLedgerForm:projectForm, projectLedgerSummary:projectSummary,
    projectLedgerHistory:projectHistory, projectLedgerStatus:node(), projectLedgerMore:node(), projectLedgerReload:node(),
    projectLedgerChart:chartPanel, financeChartForm:chartForm, financeChartStatus:node(), financeChartResult:node()};
  const doc={createElement:node, getElementById:key=>els[key]};
  for(const x of [...Object.values(els),company])x.ownerDocument=doc;
  return {doc,company,companyForm,companyResult,companyStatus,projectHistory};
}
