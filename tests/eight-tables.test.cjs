const {test}=require('node:test');
const assert=require('node:assert/strict');
const {launchBrowser,openPage,siteOrigin}=require('./browser-fixture.cjs');

test('№11 desktop — long panels keep headings and editable draft on keyboard paging',async t=>{
  const browser=await launchBrowser();
  t.after(()=>browser.close());
  const {page}=await openPage(browser,()=>undefined,{viewport:{width:1024,height:720}});
  await page.goto(siteOrigin+'/app.html');
  const panels={
    projectFxHistory:'[data-fx-scroll]',attendanceSummary:null,weeklyFinanceTable:null,
    estimateWorkerCosts:'[data-estimate-cost-region]',internalWorkReport:'[data-internal-work-table]',
    projectLedgerChart:'.finance-chart-table',pdfEstimateTableRegion:null
  };
  // Isolate the actual app regions and supply long local rows without business RPCs.
  await page.evaluate(panels=>{
    const nodes=Object.keys(panels).map(id=>document.getElementById(id).cloneNode(true));
    document.body.replaceChildren(...nodes);
    for(const el of nodes){
      el.hidden=false;el.open=true;el.style.width='600px';
      const selector=panels[el.id];
      if(el.id==='projectLedgerChart')el.innerHTML='<div class="finance-chart-table" tabindex="0"></div>';
      const region=selector?el.querySelector(selector):el;
      region.dataset.probe=el.id;
      const table=region.querySelector('table')||region.appendChild(document.createElement('table'));
      if(!table.tHead){
        const head=table.createTHead();
        if(el.id==='internalWorkReport')head.insertRow().innerHTML='<th colspan="6">Обсяги</th>';
        head.insertRow().innerHTML='<th scope="col">Назва</th>'.repeat(6);
      }
      const body=table.tBodies[0]||table.createTBody();
      const cols=table.tHead.rows[table.tHead.rows.length-1].cells.length;
      for(let i=0;i<40;i++){
        const row=body.insertRow();
        row.innerHTML='<td>Вимір № '+i+'</td>'+'<td>123 456 789,01</td>'.repeat(cols-1);
        if(el.id==='pdfEstimateTableRegion')row.cells[1].innerHTML='<input aria-label="Позиція">';
      }
    }
  },panels);
  for(const id of Object.keys(panels)){
    const region=page.locator('[data-probe="'+id+'"]');
    await region.focus();
    assert.ok(await region.evaluate(r=>r===document.activeElement&&r.scrollHeight>r.clientHeight),id);
    await region.press('PageDown');
    assert.ok(await region.evaluate(r=>{
      const head=r.querySelector('thead').getBoundingClientRect();
      return r.scrollTop>0 && Math.abs(head.top-r.getBoundingClientRect().top)<4 && head.bottom<r.getBoundingClientRect().bottom;
    }),id);
    await region.press('PageUp');
    assert.equal(await region.evaluate(r=>r.scrollTop),0,id);
  }
  const region=page.locator('#pdfEstimateTableRegion');
  await region.press('End');
  assert.ok(await region.evaluate(r=>r.scrollLeft>0 && r.scrollLeft+r.clientWidth===r.scrollWidth));
  await region.press('Home');
  const field=region.locator('input').first();
  await field.fill('Контур');
  await field.press('Home');
  await field.pressSequentially('1 ');
  await page.setViewportSize({width:1200,height:760});
  assert.equal(await field.inputValue(),'1 Контур');
  assert.ok(await field.evaluate(f=>document.activeElement===f));
});
