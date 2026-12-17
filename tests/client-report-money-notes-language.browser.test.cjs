const assert=require('node:assert/strict');
const {test}=require('node:test');
const {launchBrowser,openPage,siteOrigin}=require('./browser-fixture.cjs');

test('customer report explains counted payments and unbilled planned purchases in its print language',async()=>{
  const browser=await launchBrowser();
  const flow=await openPage(browser,()=>{throw Error('No external requests expected');});
  try{
    const {page}=flow;
    const url=siteOrigin+'/qa-report-money-notes.html';
    await page.route(url,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><main></main>'}));
    await page.goto(url);
    const output=await page.evaluate(async()=>{
      const {renderClientReport,clientReportRows}=await import('/modules/client-report.js');
      const {clientFinancialBalanceRows}=await import('/modules/client-report-financial-balance.js');
      const {mountAppLanguage}=await import('/modules/app-language.js');
      const report={project:'Об’єкт QA',period:{start:'2026-11-23',end:'2026-11-29'},
        groups:[['Кімната QA',[{date:'2026-11-24',description:'Погоджена робота',quantity:'2',unit:'м²',subtotal:25000}]]],
        knownTotal:25000,unpricedCount:0,publishedTotal:26500,
        charges:[{date:'2026-11-25',kind:'material',description:'Погоджений матеріал',subtotal:1500}],
        financialBalance:clientFinancialBalanceRows({charged_cents:'90000',paid_cents:'20000',advance_cents:'10000',refunded_cents:'5000'}),
        foreignPayments:[{date:'2026-11-24',original:'2.00 USD',booked:'85.00 UAH'}],
        purchasePlan:[{description:'Запланований матеріал QA',quantity:'3',unit:'шт',planned_on:null}]};
      const before=JSON.stringify(report);
      const rowsBefore=clientReportRows(report);
      const i18n=mountAppLanguage({storage:null});
      const root=document.querySelector('main');
      root.append(renderClientReport(document,report));
      i18n.setLanguage('en');
      const liveEnglish=root.textContent;
      i18n.setLanguage('ru');
      const liveRussian=root.textContent;
      const printDoc=document.implementation.createHTMLDocument('report');
      printDoc.body.append(renderClientReport(printDoc,report,new Map(),[],'en'));
      return {liveEnglish,liveRussian,print:printDoc.body.textContent,headings:[...printDoc.body.querySelectorAll('h2')].map(x=>x.textContent),
        before,after:JSON.stringify(report),rowsBefore,rowsAfter:clientReportRows(report)};
    });
    const english=output.print;
    assert.equal(output.liveEnglish,english);
    assert.match(english,/Ledger balance as of 2026-11-29/);
    assert.match(english,/Customer payments · 200,00\s*грн/);
    assert.match(english,/Balance per ledger · 650,00\s*грн/);
    assert.match(english,/2\.00 USD · booked: 85\.00 UAH \(already included in the balance\)/);
    assert.match(english,/Total payable · 265,00\s*грн/);
    assert.match(english,/Planned purchasesNot included in the report total\.Запланований матеріал QA · 3 шт/);
    assert.ok(output.headings.indexOf('Ledger balance as of 2026-11-29') < output.headings.indexOf('Work'));
    assert.equal(output.headings.at(-1),'Planned purchases');
    assert.match(output.liveRussian,/Оплаты заказчика · 200,00\s*грн/);
    assert.match(output.liveRussian,/уже учтено в балансе/);
    assert.match(output.liveRussian,/Не входят в сумму отчёта/);
    assert.equal(output.before,output.after);
    assert.deepEqual(output.rowsBefore,output.rowsAfter);
    flow.assertClean();
  }finally{await flow.context.close();await browser.close();}
});
